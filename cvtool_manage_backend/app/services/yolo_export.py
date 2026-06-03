"""
YOLO format export service.
Handles YOLO ZIP export with images, labels, and annotations.
"""
import io
import json
import os
import zipfile
from datetime import datetime
from typing import List, Optional
from app.services.export_base import BaseExportService


class YoloExportService(BaseExportService):
    """Service for YOLO format exports."""

    def generate_yolo_export_bytes(
        self,
        asset_ids: List[str] = None,
        split_enabled: bool = False,
        split_counts: dict = None,
        dataset_version_id: str = None
    ) -> tuple:
        """Generate YOLO ZIP and return (zip_bytes, file_name, asset_count, object_count)."""
        from app.models.annotation import Annotation

        task_no = self.generate_task_no()

        assets = self.resolve_assets(asset_ids, dataset_version_id)
        if not assets:
            return None, None, 0, 0

        classes = self._extract_classes(assets)
        zip_buffer = self._create_yolo_zip(assets, classes, split_enabled, split_counts, task_no)
        zip_buffer.seek(0)
        zip_data = zip_buffer.read()

        from app.models.annotation import Annotation
        object_count = sum(
            len(self.session.query(Annotation).filter(
                Annotation.asset_id == str(asset.id),
                Annotation.deleted_at.is_(None)
            ).all())
            for asset in assets
        )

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

        task_no = self.generate_task_no()
        meta = meta or {}

        if dataset_version_id:
            version = self.dataset_version_repo.find_by_id(uuid.UUID(dataset_version_id))
            if version:
                manifest = json.loads(version.manifest) if version.manifest else {}
                asset_ids = manifest.get("asset_ids", [])

        assets = self.resolve_assets(asset_ids, dataset_version_id)
        if not assets:
            return None

        classes = self._extract_classes(assets)
        zip_buffer = self._create_yolo_zip(
            assets, classes, split_enabled, split_counts, task_no,
            meta.get("exportUnit", export_unit or "YOLO Export"), exporter
        )
        zip_buffer.seek(0)
        zip_data = zip_buffer.read()

        file_key = self.file_service.upload_export(f"{task_no}/dataset.zip", zip_data, "application/zip")

        annotations_by_asset = {}
        for asset in assets:
            anns = self.session.query(Annotation).filter(
                Annotation.asset_id == str(asset.id),
                Annotation.deleted_at.is_(None)
            ).all()
            annotations_by_asset[asset.id] = anns

        object_count = sum(len(annotations_by_asset.get(a.id, [])) for a in assets)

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
            "object_count": object_count,
            "split_enabled": split_enabled,
            "split_counts": json.dumps(split_counts) if split_counts else None,
            "status": "completed",
            "completed_at": datetime.utcnow()
        })
        self.session.commit()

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

    def _extract_classes(self, assets) -> List[str]:
        """Extract sorted class names from assets."""
        from app.models.annotation import Annotation

        classes = sorted(set(
            ann.class_name
            for asset in assets
            for ann in self.session.query(Annotation).filter(
                Annotation.asset_id == str(asset.id),
                Annotation.deleted_at.is_(None)
            ).all()
            if ann.class_name
        ))
        return classes if classes else ["object"]

    def _create_yolo_zip(
        self,
        assets,
        classes: List[str],
        split_enabled: bool,
        split_counts: dict,
        task_no: str,
        name: str = "yolo_export",
        exporter: str = None
    ) -> io.BytesIO:
        """Create YOLO format ZIP file."""
        zip_buffer = io.BytesIO()
        with zipfile.ZipFile(zip_buffer, "w", zipfile.ZIP_DEFLATED) as zf:
            manifest = {
                "name": name,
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
                anns = self.session.query(self._get_annotation_model()).filter(
                    self._get_annotation_model().asset_id == str(asset.id),
                    self._get_annotation_model().deleted_at.is_(None)
                ).all()
                annotations_by_asset[asset.id] = anns

            for asset in assets:
                stem = os.path.splitext(asset.file_name)[0]
                ext = os.path.splitext(asset.file_name)[1] or ".jpg"

                folder = self._determine_folder(asset, split_enabled, split_counts)

                try:
                    image_data = self.file_service.download_image(asset.image_key)
                    zf.writestr(f"images/{folder}/{stem}{ext}", image_data)
                except Exception:
                    continue

                anns = annotations_by_asset.get(asset.id, [])
                label_lines = self._format_annotation_labels(anns)
                zf.writestr(f"labels/{folder}/{stem}.txt", "\n".join(label_lines))

                desc = self._create_description_record(asset, anns)
                zf.writestr(f"descriptions/{folder}/{stem}_desc.json", json.dumps(desc, ensure_ascii=False, indent=2))

        return zip_buffer

    def _get_annotation_model(self):
        from app.models.annotation import Annotation
        return Annotation

    def _determine_folder(self, asset, split_enabled: bool, split_counts: dict) -> str:
        """Determine which folder (train/val/test) the asset belongs to."""
        if not split_enabled or not split_counts:
            return "train"

        split_lookup = split_counts.get("lookup", split_counts)
        if isinstance(split_lookup, dict) and asset.asset_no in split_lookup:
            return split_lookup[asset.asset_no]
        elif asset.asset_no in split_counts.get("val", []):
            return "val"
        elif asset.asset_no in split_counts.get("test", []):
            return "test"
        return "train"

    def _format_annotation_labels(self, anns) -> List[str]:
        """Format annotations into YOLO label lines."""
        label_lines = []
        for ann in anns:
            if ann.yolo_raw:
                label_lines.append(ann.yolo_raw)
            elif ann.class_id is not None and ann.x and ann.y and ann.w and ann.h:
                label_lines.append(f"{ann.class_id} {ann.x} {ann.y} {ann.w} {ann.h}")
        return label_lines

    def _create_description_record(self, asset, anns) -> dict:
        """Create description JSON for an asset."""
        return {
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