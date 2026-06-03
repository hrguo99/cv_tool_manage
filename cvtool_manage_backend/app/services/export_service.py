"""
Export service - facade for all export operations.
Delegates to specialized export services: YoloExportService, ManifestExportService, AttributesExportService.
For backward compatibility, also contains combined methods like generate_yolo_export.
"""
import io
import zipfile
import uuid
from datetime import datetime
from typing import List, Optional
from uuid import UUID
from sqlalchemy.orm import Session
from app.repositories.dataset_version import DatasetVersionRepository
from app.repositories.export_task import ExportTaskRepository
from app.repositories.asset import AssetRepository
from app.services.file_service import FileService
from app.services.yolo_export import YoloExportService
from app.services.manifest_export import ManifestExportService
from app.services.attributes_export import AttributesExportService


class ExportService:
    """Facade for all export operations, delegates to specialized services."""

    def __init__(self, session: Session):
        self.session = session
        self.dataset_version_repo = DatasetVersionRepository(session)
        self.export_task_repo = ExportTaskRepository(session)
        self.asset_repo = AssetRepository(session)
        self.file_service = FileService()

        # Initialize specialized export services
        self.yolo_service = YoloExportService(session)
        self.manifest_service = ManifestExportService(session)
        self.attributes_service = AttributesExportService(session)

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
        """Generate YOLO ZIP bytes using YoloExportService."""
        return self.yolo_service.generate_yolo_export_bytes(
            asset_ids=asset_ids,
            split_enabled=split_enabled,
            split_counts=split_counts,
            dataset_version_id=dataset_version_id
        )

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
        """Generate YOLO export using YoloExportService."""
        return self.yolo_service.generate_yolo_export(
            asset_ids=asset_ids,
            meta=meta,
            export_unit=export_unit,
            exporter=exporter,
            export_time=export_time,
            split_enabled=split_enabled,
            split_counts=split_counts,
            dataset_version_id=dataset_version_id
        )

    def generate_manifest_export_bytes(
        self,
        asset_ids: List[str] = None,
        export_unit: str = None,
        exporter: str = None,
        dataset_version_id: str = None
    ) -> tuple:
        """Generate manifest JSON bytes using ManifestExportService."""
        return self.manifest_service.generate_manifest_export_bytes(
            asset_ids=asset_ids,
            export_unit=export_unit,
            exporter=exporter,
            dataset_version_id=dataset_version_id
        )

    def generate_attributes_export_bytes(
        self,
        asset_ids: List[str] = None,
        dataset_version_id: str = None
    ) -> tuple:
        """Generate attributes JSON bytes using AttributesExportService."""
        return self.attributes_service.generate_attributes_export_bytes(
            asset_ids=asset_ids,
            dataset_version_id=dataset_version_id
        )

    def generate_manifest_export(
        self,
        asset_ids: List[str] = None,
        meta: dict = None,
        export_unit: str = None,
        exporter: str = None,
        export_time: datetime = None,
        dataset_version_id: str = None
    ) -> dict:
        """Generate manifest export using ManifestExportService."""
        return self.manifest_service.generate_manifest_export(
            asset_ids=asset_ids,
            meta=meta,
            export_unit=export_unit,
            exporter=exporter,
            export_time=export_time,
            dataset_version_id=dataset_version_id
        )

    def generate_attributes_export(
        self,
        asset_ids: List[str] = None,
        meta: dict = None,
        dataset_version_id: str = None
    ) -> dict:
        """Generate attributes export using AttributesExportService."""
        return self.attributes_service.generate_attributes_export(
            asset_ids=asset_ids,
            meta=meta,
            dataset_version_id=dataset_version_id
        )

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