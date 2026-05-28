import uuid
import zipfile
import io
import json
import os
from datetime import datetime
from typing import List, Optional
from uuid import UUID
from sqlalchemy.orm import Session
from app.repositories.dataset_version import DatasetVersionRepository
from app.repositories.export_task import ExportTaskRepository
from app.repositories.asset import AssetRepository
from app.models.annotation import Annotation
from app.services.file_service import FileService


class ExportService:
    def __init__(self, session: Session):
        self.session = session
        self.dataset_version_repo = DatasetVersionRepository(session)
        self.export_task_repo = ExportTaskRepository(session)
        self.asset_repo = AssetRepository(session)
        self.file_service = FileService()

    def create_export_task(
        self,
        dataset_version_id: UUID,
        export_type: str,
        export_unit: str = None,
        exporter: str = None,
        export_time: datetime = None,
        exporter_id: UUID = None
    ) -> dict:
        version = self.dataset_version_repo.find_by_id(dataset_version_id)
        if not version:
            return None

        task_no = f"EXP-{datetime.now().strftime('%Y%m%d%H%M%S')}-{uuid.uuid4().hex[:6].upper()}"

        task = self.export_task_repo.create_task(
            task_no=task_no,
            dataset_version_id=dataset_version_id,
            dataset_version_name=f"{version.name} {version.version}",
            export_type=export_type,
            export_unit=export_unit,
            exporter_id=exporter_id,
            exporter_name=exporter,
            export_time=export_time
        )

        asset_ids = version.manifest.get("asset_ids", [])
        self.export_task_repo.update_task(task.id, {
            "asset_count": len(asset_ids),
            "status": "completed",
            "completed_at": datetime.utcnow()
        })
        self.session.commit()

        return {
            "id": str(task.id),
            "taskNo": task.task_no,
            "status": task.status
        }

    def generate_yolo_export_bytes(
        self,
        asset_ids: List[str] = None,
        split_enabled: bool = False,
        split_counts: dict = None,
        dataset_version_id: str = None
    ) -> tuple:
        """Generate YOLO ZIP and return (zip_bytes, file_name, asset_count, object_count)."""
        from app.models.annotation import Annotation

        task_no = f"EXP-{datetime.now().strftime('%Y%m%d%H%M%S')}-{uuid.uuid4().hex[:6].upper()}"
        meta = {}

        # If dataset_version_id is provided, look up assets from the manifest
        assets = self._resolve_assets(asset_ids, dataset_version_id)

        if not assets:
            return None, None, 0, 0

        classes = sorted(set(
            ann.class_name
            for asset in assets
            for ann in self.session.query(Annotation).filter(
                Annotation.asset_id == str(asset.id),
                Annotation.deleted_at.is_(None)
            ).all()
            if ann.class_name
        ))
        if not classes:
            classes = ["object"]

        zip_buffer = io.BytesIO()
        with zipfile.ZipFile(zip_buffer, "w", zipfile.ZIP_DEFLATED) as zf:
            manifest = {
                "name": "yolo_export",
                "version": "1.0",
                "assetCount": len(assets),
                "classCount": len(classes),
                "splitEnabled": split_enabled,
                "splitCounts": split_counts or {},
                "exportType": "yolo_zip",
                "createdAt": datetime.utcnow().isoformat(),
            }
            zf.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))
            zf.writestr("classes.txt", "\n".join(classes))

            data_yaml = f"""path: .
train: images/train
val: images/val
test: images/test

names:
"""
            for i, cls in enumerate(classes):
                data_yaml += f"  {i}: {cls}\n"
            zf.writestr("data.yaml", data_yaml)

            annotations_by_asset = {}
            for asset in assets:
                anns = self.session.query(Annotation).filter(
                    Annotation.asset_id == str(asset.id),
                    Annotation.deleted_at.is_(None)
                ).all()
                annotations_by_asset[asset.id] = anns

            for asset in assets:
                stem = os.path.splitext(asset.file_name)[0]
                ext = os.path.splitext(asset.file_name)[1] or ".jpg"

                folder = "train"
                if split_enabled and split_counts:
                    split_lookup = split_counts.get("lookup", split_counts)
                    if isinstance(split_lookup, dict) and asset.asset_no in split_lookup:
                        folder = split_lookup[asset.asset_no]
                    elif asset.asset_no in split_counts.get("val", []):
                        folder = "val"
                    elif asset.asset_no in split_counts.get("test", []):
                        folder = "test"

                try:
                    image_data = self.file_service.download_image(asset.image_key)
                    zf.writestr(f"images/{folder}/{stem}{ext}", image_data)
                except Exception:
                    continue

                anns = annotations_by_asset.get(asset.id, [])
                label_lines = []
                for ann in anns:
                    if ann.yolo_raw:
                        label_lines.append(ann.yolo_raw)
                    elif ann.class_id is not None and ann.x and ann.y and ann.w and ann.h:
                        label_lines.append(f"{ann.class_id} {ann.x} {ann.y} {ann.w} {ann.h}")
                zf.writestr(f"labels/{folder}/{stem}.txt", "\n".join(label_lines))

                desc = {
                    "asset_no": asset.asset_no,
                    "file_name": asset.file_name,
                    "width": asset.width,
                    "height": asset.height,
                    "quality": asset.quality,
                    "annotations": [
                        {
                            "class_name": ann.class_name,
                            "label": ann.label,
                            "description": ann.description,
                            "bbox_index": ann.bbox_index
                        }
                        for ann in anns
                    ]
                }
                zf.writestr(f"descriptions/{folder}/{stem}_desc.json", json.dumps(desc, ensure_ascii=False, indent=2))

        zip_buffer.seek(0)
        zip_data = zip_buffer.read()
        object_count = sum(len(annotations_by_asset.get(a.id, [])) for a in assets)

        return zip_data, f"{task_no}.zip", len(assets), object_count

    def generate_yolo_export(
        self,
        asset_ids: List[str] = None,
        meta: dict = None,
        export_unit: str = None,
        exporter: str = None,
        export_time: datetime = None,
        split_enabled: bool = False,
        split_counts: dict = None,
        dataset_version_id: str = None
    ) -> dict:
        from app.models.annotation import Annotation

        task_no = f"EXP-{datetime.now().strftime('%Y%m%d%H%M%S')}-{uuid.uuid4().hex[:6].upper()}"
        meta = meta or {}

        # If dataset_version_id is provided, look up assets from the manifest
        if dataset_version_id:
            version = self.dataset_version_repo.find_by_id(uuid.UUID(dataset_version_id))
            if version:
                manifest = json.loads(version.manifest) if version.manifest else {}
                asset_ids = manifest.get("asset_ids", [])

        assets = []
        for aid in asset_ids or []:
            # Try asset_no first, then try UUID if that fails
            asset = self.asset_repo.find_by_asset_no(aid)
            if not asset:
                try:
                    asset = self.asset_repo.find_by_id(uuid.UUID(aid))
                except (ValueError, TypeError):
                    pass
            if asset:
                assets.append(asset)

        if not assets:
            return None

        classes = sorted(set(
            ann.class_name
            for asset in assets
            for ann in self.session.query(Annotation).filter(
                Annotation.asset_id == str(asset.id),
                Annotation.deleted_at.is_(None)
            ).all()
            if ann.class_name
        ))
        if not classes:
            classes = ["object"]

        zip_buffer = io.BytesIO()
        with zipfile.ZipFile(zip_buffer, "w", zipfile.ZIP_DEFLATED) as zf:
            manifest = {
                "name": meta.get("exportUnit", export_unit or "dataset"),
                "version": "1.0",
                "assetCount": len(assets),
                "classCount": len(classes),
                "splitEnabled": split_enabled,
                "splitCounts": split_counts or {},
                "exportType": "yolo_zip",
                "createdAt": datetime.utcnow().isoformat(),
                "exporter": exporter or "system"
            }
            zf.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))
            zf.writestr("classes.txt", "\n".join(classes))

            data_yaml = f"""path: .
train: images/train
val: images/val
test: images/test

names:
"""
            for i, cls in enumerate(classes):
                data_yaml += f"  {i}: {cls}\n"
            zf.writestr("data.yaml", data_yaml)

            annotations_by_asset = {}
            for asset in assets:
                anns = self.session.query(Annotation).filter(
                    Annotation.asset_id == str(asset.id),
                    Annotation.deleted_at.is_(None)
                ).all()
                annotations_by_asset[asset.id] = anns

            for asset in assets:
                stem = os.path.splitext(asset.file_name)[0]
                ext = os.path.splitext(asset.file_name)[1] or ".jpg"

                folder = "train"
                if split_enabled and split_counts:
                    # split_counts format: {"asset_id": "train"|"val"|"test", ...}
                    # or {"train": {"count": N, ...}, "val": {"count": N, ...}, ...}
                    split_lookup = split_counts.get("lookup", split_counts)
                    if isinstance(split_lookup, dict) and asset.asset_no in split_lookup:
                        folder = split_lookup[asset.asset_no]
                    elif asset.asset_no in split_counts.get("val", []):
                        folder = "val"
                    elif asset.asset_no in split_counts.get("test", []):
                        folder = "test"

                try:
                    image_data = self.file_service.download_image(asset.image_key)
                    zf.writestr(f"images/{folder}/{stem}{ext}", image_data)
                except Exception:
                    continue

                anns = annotations_by_asset.get(asset.id, [])
                label_lines = []
                for ann in anns:
                    if ann.yolo_raw:
                        label_lines.append(ann.yolo_raw)
                    elif ann.class_id is not None and ann.x and ann.y and ann.w and ann.h:
                        label_lines.append(f"{ann.class_id} {ann.x} {ann.y} {ann.w} {ann.h}")
                zf.writestr(f"labels/{folder}/{stem}.txt", "\n".join(label_lines))

                desc = {
                    "asset_no": asset.asset_no,
                    "file_name": asset.file_name,
                    "width": asset.width,
                    "height": asset.height,
                    "quality": asset.quality,
                    "annotations": [
                        {
                            "class_name": ann.class_name,
                            "label": ann.label,
                            "description": ann.description,
                            "bbox_index": ann.bbox_index
                        }
                        for ann in anns
                    ]
                }
                zf.writestr(f"descriptions/{folder}/{stem}_desc.json", json.dumps(desc, ensure_ascii=False, indent=2))

        zip_buffer.seek(0)
        zip_data = zip_buffer.read()

        file_key = self.file_service.upload_export(f"{task_no}/dataset.zip", zip_data, "application/zip")

        task = self.export_task_repo.create_task(
            task_no=task_no,
            dataset_version_id=None,
            dataset_version_name=meta.get("exportUnit", export_unit or "YOLO Export"),
            export_type="yolo_zip",
            export_unit=export_unit,
            exporter_id=None,
            exporter_name=exporter,
            export_time=export_time
        )

        self.export_task_repo.update_task(task.id, {
            "file_key": file_key,
            "file_name": f"{task_no}.zip",
            "file_size": len(zip_data),
            "asset_count": len(assets),
            "object_count": sum(len(annotations_by_asset.get(a.id, [])) for a in assets),
            "split_enabled": split_enabled,
            "split_counts": json.dumps(split_counts) if split_counts else None,
            "status": "completed",
            "completed_at": datetime.utcnow()
        })
        self.session.commit()

        object_count = sum(len(annotations_by_asset.get(a.id, [])) for a in assets)
        return {
            "id": str(task.id),
            "taskNo": task.task_no,
            "datasetVersionId": None,
            "datasetVersionName": meta.get("exportUnit", export_unit or "YOLO Export"),
            "exportType": "yolo_zip",
            "fileName": task.file_name,
            "assetCount": len(assets),
            "objectCount": object_count,
            "splitEnabled": split_enabled,
            "exportStructure": None,
            "exportUnit": export_unit,
            "exporterName": exporter,
            "exportTime": export_time,
            "status": task.status,
            "createdAt": task.created_at
        }

    def generate_export_file(self, task_id: UUID) -> dict:
        task = self.export_task_repo.find_by_id(task_id)
        if not task:
            return None

        version = self.dataset_version_repo.find_by_id(task.dataset_version_id)
        if not version:
            return None

        asset_ids = version.manifest.get("asset_ids", [])
        zip_buffer = io.BytesIO()

        with zipfile.ZipFile(zip_buffer, "w", zipfile.ZIP_DEFLATED) as zf:
            manifest = {
                "name": version.name,
                "version": version.version,
                "assetCount": len(asset_ids),
                "exportType": task.export_type,
                "createdAt": datetime.utcnow().isoformat()
            }
            zf.writestr("manifest.json", str(manifest))
            zf.writestr("classes.txt", "坦克\n车辆\n飞机\n")

        zip_buffer.seek(0)
        file_key = f"exports/{task.task_no}/dataset.zip"
        self.session.commit()

        return {"taskId": str(task_id), "fileKey": file_key, "status": "completed"}

    def list_tasks(
        self,
        dataset_version_id: UUID = None,
        export_type: str = None,
        status: str = None,
        page: int = 1,
        page_size: int = 20
    ):
        items, total = self.export_task_repo.list_tasks(
            dataset_version_id=dataset_version_id,
            export_type=export_type,
            status=status,
            page=page,
            page_size=page_size
        )
        self.session.commit()
        return items, total

    def get_task_detail(self, task_id: UUID):
        return self.export_task_repo.find_by_id(task_id)

    def delete_task(self, task_id: UUID) -> bool:
        return self.export_task_repo.delete_task(task_id)

    def _resolve_assets(self, asset_ids: List[str] = None, dataset_version_id: str = None) -> list:
        """Resolve assets from asset_ids or dataset_version_id manifest."""
        if dataset_version_id:
            try:
                version = self.dataset_version_repo.find_by_id(uuid.UUID(dataset_version_id))
                if version:
                    manifest_data = json.loads(version.manifest) if version.manifest else {}
                    asset_ids = manifest_data.get("asset_ids", [])
            except (ValueError, TypeError):
                pass

        assets = []
        for aid in asset_ids or []:
            asset = self.asset_repo.find_by_asset_no(aid)
            if not asset:
                try:
                    asset = self.asset_repo.find_by_id(uuid.UUID(aid))
                except (ValueError, TypeError):
                    pass
            if asset:
                assets.append(asset)
        return assets

    def generate_manifest_export_bytes(
        self,
        asset_ids: List[str] = None,
        export_unit: str = None,
        exporter: str = None,
        dataset_version_id: str = None
    ) -> tuple:
        """Generate manifest JSON and return (bytes, file_name, asset_count)."""
        task_no = f"EXP-{datetime.now().strftime('%Y%m%d%H%M%S')}-{uuid.uuid4().hex[:6].upper()}"
        assets = self._resolve_assets(asset_ids, dataset_version_id)

        if not assets:
            return None, None, 0

        manifest = {
            "name": export_unit or "dataset",
            "version": "1.0",
            "assetCount": len(assets),
            "exportType": "manifest_json",
            "createdAt": datetime.utcnow().isoformat(),
            "exporter": exporter or "system",
            "assets": [
                {
                    "asset_no": asset.asset_no,
                    "file_name": asset.file_name,
                    "batch_id": asset.batch_id,
                    "width": asset.width,
                    "height": asset.height,
                    "quality": asset.quality,
                    "uploader_org": asset.uploader_org,
                }
                for asset in assets
            ]
        }

        manifest_json = json.dumps(manifest, ensure_ascii=False, indent=2)
        manifest_bytes = manifest_json.encode("utf-8")
        return manifest_bytes, f"{task_no}_manifest.json", len(assets)

    def generate_attributes_export_bytes(
        self,
        asset_ids: List[str] = None,
        dataset_version_id: str = None
    ) -> tuple:
        """Generate attributes JSON and return (bytes, file_name, asset_count, object_count)."""
        from app.models.annotation import Annotation

        task_no = f"EXP-{datetime.now().strftime('%Y%m%d%H%M%S')}-{uuid.uuid4().hex[:6].upper()}"
        assets = self._resolve_assets(asset_ids, dataset_version_id)

        if not assets:
            return None, None, 0, 0

        annotations_by_asset = {}
        for asset in assets:
            anns = self.session.query(Annotation).filter(
                Annotation.asset_id == str(asset.id),
                Annotation.deleted_at.is_(None)
            ).all()
            annotations_by_asset[asset.id] = anns

        attributes_data = {
            "exportTime": datetime.utcnow().isoformat(),
            "assetCount": len(assets),
            "assets": [
                {
                    "asset_no": asset.asset_no,
                    "file_name": asset.file_name,
                    "width": asset.width,
                    "height": asset.height,
                    "quality": asset.quality,
                    "image_attributes": asset.image_attributes if isinstance(asset.image_attributes, dict) else (json.loads(asset.image_attributes) if asset.image_attributes else {}),
                    "annotations": [
                        {
                            "class_id": ann.class_id,
                            "class_name": ann.class_name,
                            "label": ann.label,
                            "description": ann.description,
                            "bbox_index": ann.bbox_index,
                            "attributes": ann.attributes if isinstance(ann.attributes, dict) else (json.loads(ann.attributes) if ann.attributes else {}),
                        }
                        for ann in annotations_by_asset.get(asset.id, [])
                    ]
                }
                for asset in assets
            ]
        }

        attrs_json = json.dumps(attributes_data, ensure_ascii=False, indent=2)
        attrs_bytes = attrs_json.encode("utf-8")
        object_count = sum(len(annotations_by_asset.get(a.id, [])) for a in assets)
        return attrs_bytes, f"{task_no}_attributes.json", len(assets), object_count

    def generate_manifest_export(
        self,
        asset_ids: List[str] = None,
        meta: dict = None,
        export_unit: str = None,
        exporter: str = None,
        export_time: datetime = None,
        dataset_version_id: str = None
    ) -> dict:
        task_no = f"EXP-{datetime.now().strftime('%Y%m%d%H%M%S')}-{uuid.uuid4().hex[:6].upper()}"
        meta = meta or {}

        # If dataset_version_id is provided, look up assets from the manifest
        if dataset_version_id:
            version = self.dataset_version_repo.find_by_id(uuid.UUID(dataset_version_id))
            if version:
                manifest = json.loads(version.manifest) if version.manifest else {}
                asset_ids = manifest.get("asset_ids", [])

        assets = []
        for aid in asset_ids or []:
            asset = self.asset_repo.find_by_asset_no(aid)
            if not asset:
                try:
                    asset = self.asset_repo.find_by_id(uuid.UUID(aid))
                except (ValueError, TypeError):
                    pass
            if asset:
                assets.append(asset)

        if not assets:
            return None

        task = self.export_task_repo.create_task(
            task_no=task_no,
            dataset_version_id=None,
            dataset_version_name=meta.get("exportUnit", export_unit or "Manifest Export"),
            export_type="manifest_json",
            export_unit=export_unit,
            exporter_id=None,
            exporter_name=exporter,
            export_time=export_time
        )

        manifest = {
            "name": meta.get("exportUnit", export_unit or "dataset"),
            "version": "1.0",
            "assetCount": len(assets),
            "exportType": "manifest_json",
            "createdAt": datetime.utcnow().isoformat(),
            "exporter": exporter or "system",
            "assets": [
                {
                    "asset_no": asset.asset_no,
                    "file_name": asset.file_name,
                    "batch_id": asset.batch_id,
                    "width": asset.width,
                    "height": asset.height,
                    "quality": asset.quality,
                    "uploader_org": asset.uploader_org,
                }
                for asset in assets
            ]
        }

        manifest_json = json.dumps(manifest, ensure_ascii=False, indent=2)
        manifest_bytes = manifest_json.encode("utf-8")

        file_key = self.file_service.upload_export(f"{task_no}_manifest/manifest.json", manifest_bytes, "application/json")

        self.export_task_repo.update_task(task.id, {
            "file_key": file_key,
            "file_name": f"{task_no}_manifest.json",
            "file_size": len(manifest_bytes),
            "asset_count": len(assets),
            "status": "completed",
            "completed_at": datetime.utcnow()
        })
        self.session.commit()

        return {
            "id": str(task.id),
            "taskNo": task.task_no,
            "datasetVersionId": None,
            "datasetVersionName": meta.get("exportUnit", export_unit or "Manifest Export"),
            "exportType": "manifest_json",
            "fileName": task.file_name,
            "assetCount": len(assets),
            "objectCount": 0,
            "splitEnabled": False,
            "exportStructure": None,
            "exportUnit": export_unit,
            "exporterName": exporter,
            "exportTime": export_time,
            "status": task.status,
            "createdAt": task.created_at
        }

    def generate_attributes_export(
        self,
        asset_ids: List[str] = None,
        meta: dict = None,
        dataset_version_id: str = None
    ) -> dict:
        from app.models.annotation import Annotation

        task_no = f"EXP-{datetime.now().strftime('%Y%m%d%H%M%S')}-{uuid.uuid4().hex[:6].upper()}"
        meta = meta or {}

        # If dataset_version_id is provided, look up assets from the manifest
        if dataset_version_id:
            version = self.dataset_version_repo.find_by_id(uuid.UUID(dataset_version_id))
            if version:
                manifest = json.loads(version.manifest) if version.manifest else {}
                asset_ids = manifest.get("asset_ids", [])

        assets = []
        for aid in asset_ids or []:
            asset = self.asset_repo.find_by_asset_no(aid)
            if not asset:
                try:
                    asset = self.asset_repo.find_by_id(uuid.UUID(aid))
                except (ValueError, TypeError):
                    pass
            if asset:
                assets.append(asset)

        if not assets:
            return None

        task = self.export_task_repo.create_task(
            task_no=task_no,
            dataset_version_id=None,
            dataset_version_name="Attributes Export",
            export_type="attributes_json",
            exporter_id=None,
            exporter_name=None,
            export_time=None
        )

        annotations_by_asset = {}
        for asset in assets:
            anns = self.session.query(Annotation).filter(
                Annotation.asset_id == str(asset.id),
                Annotation.deleted_at.is_(None)
            ).all()
            annotations_by_asset[asset.id] = anns

        attributes_data = {
            "exportTime": datetime.utcnow().isoformat(),
            "assetCount": len(assets),
            "assets": [
                {
                    "asset_no": asset.asset_no,
                    "file_name": asset.file_name,
                    "width": asset.width,
                    "height": asset.height,
                    "quality": asset.quality,
                    "image_attributes": asset.image_attributes if isinstance(asset.image_attributes, dict) else (json.loads(asset.image_attributes) if asset.image_attributes else {}),
                    "annotations": [
                        {
                            "class_id": ann.class_id,
                            "class_name": ann.class_name,
                            "label": ann.label,
                            "description": ann.description,
                            "bbox_index": ann.bbox_index,
                            "attributes": ann.attributes if isinstance(ann.attributes, dict) else (json.loads(ann.attributes) if ann.attributes else {}),
                        }
                        for ann in annotations_by_asset.get(asset.id, [])
                    ]
                }
                for asset in assets
            ]
        }

        attrs_json = json.dumps(attributes_data, ensure_ascii=False, indent=2)
        attrs_bytes = attrs_json.encode("utf-8")

        file_key = self.file_service.upload_export(f"{task_no}_attributes/attributes.json", attrs_bytes, "application/json")

        self.export_task_repo.update_task(task.id, {
            "file_key": file_key,
            "file_name": f"{task_no}_attributes.json",
            "file_size": len(attrs_bytes),
            "asset_count": len(assets),
            "object_count": sum(len(annotations_by_asset.get(a.id, [])) for a in assets),
            "status": "completed",
            "completed_at": datetime.utcnow()
        })
        self.session.commit()

        object_count = sum(len(annotations_by_asset.get(a.id, [])) for a in assets)
        return {
            "id": str(task.id),
            "taskNo": task.task_no,
            "datasetVersionId": None,
            "datasetVersionName": "Attributes Export",
            "exportType": "attributes_json",
            "fileName": task.file_name,
            "assetCount": len(assets),
            "objectCount": object_count,
            "splitEnabled": False,
            "exportStructure": None,
            "exportUnit": None,
            "exporterName": None,
            "exportTime": None,
            "status": task.status,
            "createdAt": task.created_at
        }