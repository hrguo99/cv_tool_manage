"""
Base export service containing shared logic for all export formats.
"""
import uuid
from datetime import datetime
from typing import List, Optional, Tuple
from uuid import UUID
from sqlalchemy.orm import Session
from app.repositories.dataset_version import DatasetVersionRepository
from app.repositories.export_task import ExportTaskRepository
from app.repositories.asset import AssetRepository
from app.services.file_service import FileService


class BaseExportService:
    """Base class for export services, contains shared logic."""

    def __init__(self, session: Session):
        self.session = session
        self.dataset_version_repo = DatasetVersionRepository(session)
        self.export_task_repo = ExportTaskRepository(session)
        self.asset_repo = AssetRepository(session)
        self.file_service = FileService()

    def resolve_assets(self, asset_ids: List[str] = None, dataset_version_id: str = None) -> list:
        """Resolve assets from asset_ids or dataset_version_id manifest."""
        import json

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

    def create_task_record(
        self,
        task_no: str,
        dataset_version_name: str,
        export_type: str,
        export_unit: str = None,
        exporter: str = None,
        export_time: datetime = None,
        file_key: str = None,
        file_name: str = None,
        file_size: int = None,
        asset_count: int = None,
        object_count: int = None,
    ):
        """Create an export task record."""
        task = self.export_task_repo.create_task(
            task_no=task_no,
            dataset_version_id=None,
            dataset_version_name=dataset_version_name,
            export_type=export_type,
            export_unit=export_unit,
            exporter_id=None,
            exporter_name=exporter,
            export_time=export_time
        )

        update_data = {
            "status": "completed",
            "completed_at": datetime.utcnow()
        }
        if file_key:
            update_data["file_key"] = file_key
        if file_name:
            update_data["file_name"] = file_name
        if file_size:
            update_data["file_size"] = file_size
        if asset_count is not None:
            update_data["asset_count"] = asset_count
        if object_count is not None:
            update_data["object_count"] = object_count

        self.export_task_repo.update_task(task.id, update_data)
        self.session.commit()
        return task

    def generate_task_no(self) -> str:
        """Generate a unique task number."""
        return f"EXP-{datetime.now().strftime('%Y%m%d%H%M%S')}-{uuid.uuid4().hex[:6].upper()}"