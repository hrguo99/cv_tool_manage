from typing import Optional, List
from datetime import datetime
from uuid import UUID
import os
import zipfile
import io
import json
import tempfile
import uuid
from sqlalchemy.orm import Session
from app.repositories.batch import BatchRepository
from app.repositories.asset import PendingAssetRepository, AssetRepository
from app.repositories.review import ReviewRecordRepository
from app.services.file_service import FileService
from app.utils.minio_client import MinioClient
from app.models.annotation import Annotation
from app.models.asset import PendingAsset
from app.core.logging_config import get_logger

logger = get_logger("app.services.import_service")


class ImportService:
    def __init__(self, session: Session):
        self.session = session
        self.batch_repo = BatchRepository(session)
        self.pending_asset_repo = PendingAssetRepository(session)
        self.asset_repo = AssetRepository(session)
        self.review_record_repo = ReviewRecordRepository(session)
        self.file_service = FileService()
        self.minio = MinioClient.get_instance()

    def create_batch(self, batch_name: str, uploader_org: str = None, source_type: str = "zip") -> dict:
        logger.info(f"Creating batch: name={batch_name}, uploader={uploader_org}")
        batch_no = f"B-{datetime.now().strftime('%Y%m%d')}-{uuid.uuid4().hex[:8].upper()}"
        batch = self.batch_repo.create_batch(
            batch_no=batch_no,
            batch_name=batch_name,
            uploader_org=uploader_org,
            source_type=source_type
        )
        return {
            "id": str(batch.id),
            "batchNo": batch.batch_no,
            "batchName": batch.batch_name,
            "uploaderOrg": batch.uploader_org,
            "sourceType": batch.source_type,
            "status": batch.status,
            "reviewStatus": batch.review_status or "pending",
            "reviewRatio": 10,
            "sampleCount": 0,
            "passedSampleCount": 0,
            "failedSampleCount": 0,
            "imageCount": 0,
            "objectCount": 0,
            "classCount": 0,
        }

    def upload_file(self, batch_id: UUID, file_data: bytes, filename: str):
        batch = self.batch_repo.find_by_id(batch_id)
        if not batch:
            return None

        # Upload the original file to MinIO
        file_key = f"batches/{batch.batch_no}/{uuid.uuid4().hex}/{filename}"
        self.minio.upload_data(
            bucket=MinioClient.BUCKETS["uploads"],
            object_name=file_key,
            data=file_data,
            content_type="application/zip"
        )

        # Store file key in batch record
        self.batch_repo.update_batch(batch_id, {
            "file_key": file_key,
            "file_size": len(file_data),
            "status": "uploaded"
        })
        self.session.commit()
        return {"batchId": str(batch_id), "fileKey": file_key, "fileSize": len(file_data)}

    def upload_zip(self, batch_id: UUID, zip_data: bytes, filename: str) -> dict:
        """Upload a ZIP file and store it for later parsing"""
        batch = self.batch_repo.find_by_id(batch_id)
        if not batch:
            return None

        file_key = f"batches/{batch.batch_no}/{uuid.uuid4().hex}/{filename}"
        self.minio.upload_data(
            bucket=MinioClient.BUCKETS["uploads"],
            object_name=file_key,
            data=zip_data,
            content_type="application/zip"
        )

        self.batch_repo.update_batch(batch_id, {
            "file_key": file_key,
            "file_size": len(zip_data),
            "status": "uploaded"
        })
        self.session.commit()
        return {"batchId": str(batch_id), "fileKey": file_key, "fileSize": len(zip_data)}

    def upload_files(self, batch_id: UUID, files: list, filenames: list = None) -> dict:
        """Upload multiple image files for a batch"""
        batch = self.batch_repo.find_by_id(batch_id)
        if not batch:
            return None

        # Store file keys for all uploaded files
        file_keys = []
        total_size = 0
        for i, file_data in enumerate(files):
            filename = filenames[i] if filenames and i < len(filenames) else f"image_{i}.jpg"
            file_key = f"batches/{batch.batch_no}/{uuid.uuid4().hex}/{filename}"
            content_type = f"image/{filename.split('.')[-1]}" if '.' in filename else "image/jpeg"
            self.minio.upload_data(
                bucket=MinioClient.BUCKETS["uploads"],
                object_name=file_key,
                data=file_data,
                content_type=content_type
            )
            file_keys.append(file_key)
            total_size += len(file_data)

        # Store all file keys as JSON in batch record
        self.batch_repo.update_batch(batch_id, {
            "file_key": json.dumps(file_keys),
            "file_size": total_size,
            "status": "uploaded"
        })
        self.session.commit()
        return {"batchId": str(batch_id), "fileKeys": file_keys, "fileSize": total_size, "count": len(file_keys)}

    def parse_batch(self, batch_id: UUID) -> dict:
        batch = self.batch_repo.find_by_id(batch_id)
        if not batch:
            return None

        if not batch.file_key:
            return None

        # Check if file_key is JSON array (new multiple files format)
        try:
            file_keys = json.loads(batch.file_key)
            if isinstance(file_keys, list) and len(file_keys) > 0:
                # New format: multiple image files stored directly
                return self._parse_multiple_images(batch, file_keys)
        except (json.JSONDecodeError, TypeError):
            pass

        # Old format: single zip file
        zip_data = self.file_service.download_batch_file(batch.file_key)

        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as temp_dir:
            with zipfile.ZipFile(io.BytesIO(zip_data), "r") as zf:
                zf.extractall(temp_dir)

            # Collect all files
            all_files = []
            for root, dirs, files in os.walk(temp_dir):
                for fname in files:
                    full_path = os.path.join(root, fname)
                    rel_path = os.path.relpath(full_path, temp_dir)
                    all_files.append((rel_path.replace("\\", "/"), full_path))

            # Group files by type
            image_extensions = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}
            images = []
            descriptions = {}

            for rel_path, full_path in all_files:
                lower = rel_path.lower()
                fname = os.path.basename(lower)

                if any(lower.endswith(ext) for ext in image_extensions):
                    images.append((rel_path, full_path))
                elif lower.endswith(".json") and ("description" in lower or "attr" in lower or "annotation" in lower or fname.endswith("_desc")):
                    # This is a description JSON
                    key = os.path.splitext(os.path.basename(rel_path))[0].replace("_desc", "")
                    try:
                        with open(full_path, "r", encoding="utf-8") as f:
                            content = f.read().replace("\ufeff", "")
                            descriptions[key] = json.loads(content)
                    except Exception:
                        pass

            # Process each image
            total_images = len(images)
            total_objects = 0
            all_classes = set()
            warnings = []
            pass_count = 0
            warning_count = 0

            for rel_path, full_path in images:
                try:
                    # Generate asset number
                    asset_no = f"IMG-{datetime.now().strftime('%Y%m%d')}-{uuid.uuid4().hex[:8].upper()}"

                    # Get base name for looking up description
                    base_name = os.path.splitext(os.path.basename(rel_path))[0].replace("_desc", "")
                    desc_data = descriptions.get(base_name, {})
                    desc_source = f"{base_name}_desc.json"

                    # Extract image attributes
                    image_attrs = self._extract_image_attributes(desc_data, desc_source)

                    # Upload image to MinIO
                    with open(full_path, "rb") as f:
                        image_data = f.read()
                    image_key = self.file_service.upload_image(asset_no, image_data, os.path.basename(rel_path))

                    # Get image dimensions
                    from PIL import Image
                    img = Image.open(full_path)
                    width, height = img.size
                    img.close()

                    # Extract annotations/boxes
                    annotations = desc_data.get("annotations") or desc_data.get("objects") or desc_data.get("targets") or desc_data.get("shapes") or []
                    object_count = len(annotations)

                    # Collect class names
                    for ann in annotations:
                        class_name = ann.get("class_name") or ann.get("className") or ann.get("label") or ann.get("class_id")
                        if class_name:
                            all_classes.add(class_name)

                    # Determine quality
                    quality = "pass"
                    issues = []
                    if object_count == 0:
                        issues.append({"level": "warning", "message": "无标注对象"})
                        quality = "warning"

                    if quality == "pass":
                        pass_count += 1
                    else:
                        warning_count += 1

                    total_objects += object_count

                    # Create pending asset
                    self._create_pending_asset(
                        asset_no=asset_no,
                        batch_id=batch_id,
                        file_name=os.path.basename(rel_path),
                        original_path=rel_path,
                        image_key=image_key,
                        width=width,
                        height=height,
                        quality=quality,
                        issues=issues,
                        image_attributes=image_attrs,
                        yolo_raw="",
                        annotations=annotations
                    )

                except Exception as e:
                    warnings.append({"level": "error", "message": f"处理文件 {rel_path} 失败: {str(e)}"})
                    self.session.rollback()

            try:
                self.batch_repo.update_batch(batch_id, {
                    "status": "pending_review",
                    "review_status": "pending",
                    "image_count": total_images,
                    "object_count": total_objects,
                    "class_count": len(all_classes),
                    "parsed_pass_count": pass_count,
                    "parsed_warning_count": warning_count
                })
                self.session.commit()
            except Exception as e:
                self.session.rollback()
                warnings.append({"level": "error", "message": f"更新批次状态失败: {str(e)}"})
                self.session.begin()

            return {
                "batchId": str(batch_id),
                "status": "pending_review",
                "imageCount": total_images,
                "objectCount": total_objects,
                "classCount": len(all_classes),
                "warnings": warnings
            }

    def _parse_multiple_images(self, batch, file_keys: list) -> dict:
        """Parse batch with multiple image files stored directly in MinIO"""
        total_images = len(file_keys)
        total_objects = 0
        all_classes = set()
        warnings = []

        for file_key in file_keys:
            try:
                # Download image from MinIO
                image_data = self.file_service.download_batch_file(file_key)

                # Generate asset number
                asset_no = f"IMG-{datetime.now().strftime('%Y%m%d')}-{uuid.uuid4().hex[:8].upper()}"

                # Get filename from path
                filename = os.path.basename(file_key)

                # Upload image to images bucket
                image_key = self.file_service.upload_image(asset_no, image_data, filename)

                # Get image dimensions using PIL
                try:
                    from PIL import Image
                    import io
                    img = Image.open(io.BytesIO(image_data))
                    width, height = img.size
                except Exception:
                    width, height = 0, 0

                # Create pending asset record
                pending_asset = PendingAsset(
                    asset_no=asset_no,
                    batch_id=batch.id,
                    file_name=filename,
                    image_key=image_key,
                    width=width,
                    height=height
                )
                self.session.add(pending_asset)
                self.session.flush()
            except Exception as e:
                warnings.append(f"Failed to process {filename}: {str(e)}")

        # Update batch statistics
        self.batch_repo.update_batch(batch.id, {
            "status": "pending_review",
            "image_count": total_images,
            "object_count": total_objects,
            "class_count": len(all_classes)
        })
        self.session.commit()

        return {
            "batchId": str(batch.id),
            "status": "pending_review",
            "imageCount": total_images,
            "objectCount": total_objects,
            "classCount": len(all_classes),
            "warnings": warnings
        }

    def _extract_image_attributes(self, desc_data: dict, source_path: str) -> dict:
        """Extract normalized image attributes from description JSON"""
        nested = desc_data.get("image_attributes")
        source = nested if isinstance(nested, dict) else desc_data

        attrs = {}

        # Extract standard fields with fallbacks
        env_keys = ["环境", "environment"]
        weather_keys = ["天气", "weather"]
        light_keys = ["光照", "light", "time_of_day"]

        def get_value(keys, data):
            for key in keys:
                if key in data:
                    return data[key]
            return ""

        attrs["环境"] = get_value(env_keys, source) or get_value(env_keys, desc_data)
        attrs["天气"] = get_value(weather_keys, source) or get_value(weather_keys, desc_data)
        attrs["光照"] = get_value(light_keys, source) or get_value(light_keys, desc_data)
        attrs["upload_unit"] = "单位1"
        attrs["source_description"] = source_path

        return attrs

    def _create_pending_asset(
        self,
        asset_no: str,
        batch_id: UUID,
        file_name: str,
        original_path: str,
        image_key: str,
        width: int,
        height: int,
        quality: str,
        issues: list,
        image_attributes: dict,
        yolo_raw: str,
        annotations: list
    ):
        from app.models.annotation import Asset
        from app.models.asset import PendingAsset, PendingAnnotation

        # Create pending asset
        pending_asset = PendingAsset(
            id=str(uuid.uuid4()),
            asset_no=asset_no,
            batch_id=str(batch_id),
            file_name=file_name,
            original_path=original_path,
            image_key=image_key,
            width=width,
            height=height,
            quality=quality,
            issues=json.dumps(issues, ensure_ascii=False),
            image_attributes=image_attributes,
            review_status="pending"
        )
        self.session.add(pending_asset)

        # Create pending annotations
        for idx, ann in enumerate(annotations):
            class_name = ann.get("class_name") or ann.get("className") or ann.get("label") or ann.get("class_id") or "未命名目标"
            pending_ann = PendingAnnotation(
                id=str(uuid.uuid4()),
                asset_id=pending_asset.id,
                annotation_type="bbox",
                class_id=None,
                class_name=class_name,
                label=class_name,
                x=str(ann.get("x", "")),
                y=str(ann.get("y", "")),
                w=str(ann.get("w", "")),
                h=str(ann.get("h", "")),
                bbox_index=idx,
                target_id=ann.get("target_id") or ann.get("id") or f"target-{idx + 1}",
                attributes=json.dumps(ann.get("attributes") or ann.get("attrs") or {}, ensure_ascii=False),
                description=ann.get("description") or "",
                anchor=json.dumps(ann.get("anchor") or ann.get("bbox") or {}, ensure_ascii=False)
            )
            self.session.add(pending_ann)

        self.session.flush()
        return pending_asset

    def list_batches(self, stock_status: str = None, review_status: str = None, **kwargs):
        items, total = self.batch_repo.list_batches(
            stock_status=stock_status,
            review_status=review_status,
            **kwargs
        )
        self.session.commit()
        return items, total

    def get_batch_detail(self, batch_id: UUID):
        return self.batch_repo.find_by_id(batch_id)

    def delete_batch(self, batch_id: UUID) -> bool:
        from app.models.annotation import Annotation, Asset
        from app.models.asset import PendingAnnotation, PendingAsset
        from app.models.asset_attribute import AssetAttribute
        from app.models.review_record import ReviewRecord
        from sqlalchemy import func, update
        batch_id_str = str(batch_id)
        now = datetime.utcnow()

        # 1. 批量软删除 Asset 及关联数据 — 直接按 batch_id 删，不先查 ID 列表
        # annotations
        self.session.execute(
            update(Annotation).where(
                Annotation.asset_id.in_(
                    self.session.query(Asset.id).filter(
                        Asset.batch_id == batch_id_str,
                        Asset.deleted_at.is_(None)
                    )
                ),
                Annotation.deleted_at.is_(None)
            ).values(deleted_at=now)
        )
        # asset_attributes
        self.session.execute(
            update(AssetAttribute).where(
                AssetAttribute.asset_id.in_(
                    self.session.query(Asset.id).filter(
                        Asset.batch_id == batch_id_str,
                        Asset.deleted_at.is_(None)
                    )
                ),
                AssetAttribute.deleted_at.is_(None)
            ).values(deleted_at=func.now())
        )
        # assets
        self.session.query(Asset).filter(
            Asset.batch_id == batch_id_str,
            Asset.deleted_at.is_(None)
        ).update({Asset.deleted_at: now}, synchronize_session=False)

        # 2. 批量软删除 PendingAsset 及关联数据
        # pending_annotations
        self.session.execute(
            update(PendingAnnotation).where(
                PendingAnnotation.asset_id.in_(
                    self.session.query(PendingAsset.id).filter(
                        PendingAsset.batch_id == batch_id_str,
                        PendingAsset.deleted_at.is_(None)
                    )
                ),
                PendingAnnotation.deleted_at.is_(None)
            ).values(deleted_at=now)
        )
        # pending_assets
        self.session.query(PendingAsset).filter(
            PendingAsset.batch_id == batch_id_str,
            PendingAsset.deleted_at.is_(None)
        ).update({PendingAsset.deleted_at: now}, synchronize_session=False)

        # 3. 软删除 review_records（按 batch_id 直接删）
        self.session.query(ReviewRecord).filter(
            ReviewRecord.batch_id == batch_id_str,
            ReviewRecord.deleted_at.is_(None)
        ).update({ReviewRecord.deleted_at: now}, synchronize_session=False)

        # 4. 软删除批次本身
        self.batch_repo.delete_batch(batch_id)
        return True