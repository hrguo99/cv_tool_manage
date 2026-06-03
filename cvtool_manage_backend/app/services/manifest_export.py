"""
Manifest JSON export service.
Exports asset metadata as JSON manifest.
"""
import io
import json
from datetime import datetime
from typing import List, Optional
from app.services.export_base import BaseExportService


class ManifestExportService(BaseExportService):
    """Service for manifest JSON exports."""

    def generate_manifest_export_bytes(
        self,
        asset_ids: List[str] = None,
        export_unit: str = None,
        exporter: str = None,
        dataset_version_id: str = None
    ) -> tuple:
        """Generate manifest JSON and return (bytes, file_name, asset_count)."""
        task_no = self.generate_task_no()
        assets = self.resolve_assets(asset_ids, dataset_version_id)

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

    def generate_manifest_export(
        self,
        asset_ids: List[str] = None,
        meta: dict = None,
        export_unit: str = None,
        exporter: str = None,
        export_time: datetime = None,
        dataset_version_id: str = None
    ) -> dict:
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
            dataset_version_name=meta.get("exportUnit", export_unit or "Manifest Export"),
            export_type="manifest_json",
            export_unit=export_unit,
            exporter_id=None,
            exporter_name=exporter,
            export_time=export_time
        )

        manifest_data = {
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

        manifest_json = json.dumps(manifest_data, ensure_ascii=False, indent=2)
        manifest_bytes = manifest_json.encode("utf-8")

        file_key = self.file_service.upload_export(
            f"{task_no}_manifest/manifest.json",
            manifest_bytes,
            "application/json"
        )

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