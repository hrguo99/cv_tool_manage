"""
Attributes JSON export service.
Exports asset attributes and annotations as JSON.
"""
import io
import json
from datetime import datetime
from typing import List
from app.services.export_base import BaseExportService


class AttributesExportService(BaseExportService):
    """Service for attributes JSON exports."""

    def generate_attributes_export_bytes(
        self,
        asset_ids: List[str] = None,
        dataset_version_id: str = None
    ) -> tuple:
        """Generate attributes JSON and return (bytes, file_name, asset_count, object_count)."""
        from app.models.annotation import Annotation

        task_no = self.generate_task_no()
        assets = self.resolve_assets(asset_ids, dataset_version_id)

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
                self._format_asset_record(asset, annotations_by_asset.get(asset.id, []))
                for asset in assets
            ]
        }

        attrs_json = json.dumps(attributes_data, ensure_ascii=False, indent=2)
        attrs_bytes = attrs_json.encode("utf-8")
        object_count = sum(len(annotations_by_asset.get(a.id, [])) for a in assets)
        return attrs_bytes, f"{task_no}_attributes.json", len(assets), object_count

    def generate_attributes_export(
        self,
        asset_ids: List[str] = None,
        meta: dict = None,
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
                self._format_asset_record(asset, annotations_by_asset.get(asset.id, []))
                for asset in assets
            ]
        }

        attrs_json = json.dumps(attributes_data, ensure_ascii=False, indent=2)
        attrs_bytes = attrs_json.encode("utf-8")

        file_key = self.file_service.upload_export(
            f"{task_no}_attributes/attributes.json",
            attrs_bytes,
            "application/json"
        )

        object_count = sum(len(annotations_by_asset.get(a.id, [])) for a in assets)

        self.export_task_repo.update_task(task.id, {
            "file_key": file_key,
            "file_name": f"{task_no}_attributes.json",
            "file_size": len(attrs_bytes),
            "asset_count": len(assets),
            "object_count": object_count,
            "status": "completed",
            "completed_at": datetime.utcnow()
        })
        self.session.commit()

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

    def _format_asset_record(self, asset, anns: list) -> dict:
        """Format an asset and its annotations into a record."""
        return {
            "asset_no": asset.asset_no,
            "file_name": asset.file_name,
            "width": asset.width,
            "height": asset.height,
            "quality": asset.quality,
            "image_attributes": self._parse_json_field(asset.image_attributes),
            "annotations": [
                {
                    "class_id": ann.class_id,
                    "class_name": ann.class_name,
                    "label": ann.label,
                    "description": ann.description,
                    "bbox_index": ann.bbox_index,
                    "attributes": self._parse_json_field(ann.attributes),
                }
                for ann in anns
            ]
        }

    def _parse_json_field(self, field_value):
        """Parse JSON field from string or dict."""
        if isinstance(field_value, dict):
            return field_value
        if field_value:
            try:
                import json
                return json.loads(field_value)
            except Exception:
                pass
        return {}