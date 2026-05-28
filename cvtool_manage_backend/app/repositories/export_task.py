from typing import Optional, List
from uuid import UUID
from sqlalchemy import and_
from sqlalchemy.orm import Session
from app.models.export_task import ExportTask
from app.repositories.base import BaseRepository


class ExportTaskRepository(BaseRepository[ExportTask]):
    def __init__(self, session: Session):
        super().__init__(ExportTask, session)

    def find_by_id(self, id: UUID) -> Optional[ExportTask]:
        return self.get_by_id(id)

    def find_by_task_no(self, task_no: str) -> Optional[ExportTask]:
        return self.session.query(ExportTask).filter(
            ExportTask.task_no == task_no,
            ExportTask.deleted_at.is_(None)
        ).first()

    def create_task(
        self,
        task_no: str,
        dataset_version_id: UUID,
        dataset_version_name: str = None,
        export_type: str = "yolo_zip",
        export_unit: str = None,
        exporter_id: UUID = None,
        exporter_name: str = None,
        export_time=None
    ) -> ExportTask:
        task = ExportTask(
            task_no=task_no,
            dataset_version_id=dataset_version_id,
            dataset_version_name=dataset_version_name,
            export_type=export_type,
            export_unit=export_unit,
            exporter_id=exporter_id,
            exporter_name=exporter_name,
            export_time=export_time,
            status="pending"
        )
        return self.create(task)

    def update_task(self, id: UUID, data: dict) -> Optional[ExportTask]:
        return self.update(id, data)

    def delete_task(self, id: UUID) -> bool:
        return self.soft_delete(id)

    def list_tasks(
        self,
        dataset_version_id: UUID = None,
        export_type: str = None,
        status: str = None,
        page: int = 1,
        page_size: int = 20
    ):
        conditions = [ExportTask.deleted_at.is_(None)]

        if dataset_version_id:
            conditions.append(ExportTask.dataset_version_id == dataset_version_id)
        if export_type:
            conditions.append(ExportTask.export_type == export_type)
        if status:
            conditions.append(ExportTask.status == status)

        q = self.session.query(ExportTask).filter(and_(*conditions)).order_by(ExportTask.created_at.desc())
        offset = (page - 1) * page_size
        q = q.offset(offset).limit(page_size)
        items = list(q.all())

        from sqlalchemy import func
        total = self.session.query(func.count()).select_from(ExportTask).filter(and_(*conditions)).scalar()

        return items, total