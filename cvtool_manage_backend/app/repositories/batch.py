from typing import Optional, List
from uuid import UUID
from sqlalchemy import and_, or_
from sqlalchemy.orm import Session
from app.models.import_batch import ImportBatch
from app.repositories.base import BaseRepository


class BatchRepository(BaseRepository[ImportBatch]):
    def __init__(self, session: Session):
        super().__init__(ImportBatch, session)

    def find_by_id(self, id: UUID) -> Optional[ImportBatch]:
        return self.get_by_id(id)

    def find_by_ids(self, ids: list) -> dict:
        """Batch fetch batches by IDs. Returns {id: ImportBatch}."""
        if not ids:
            return {}
        id_strs = [str(i) for i in ids]
        rows = self.session.query(ImportBatch).filter(
            ImportBatch.id.in_(id_strs),
            ImportBatch.deleted_at.is_(None)
        ).all()
        return {str(r.id): r for r in rows}

    def find_by_batch_no(self, batch_no: str) -> Optional[ImportBatch]:
        return self.session.query(ImportBatch).filter(
            ImportBatch.batch_no == batch_no,
            ImportBatch.deleted_at.is_(None)
        ).first()

    def create_batch(
        self,
        batch_no: str,
        batch_name: str,
        uploader_org: str = None,
        uploader_id: UUID = None,
        source_type: str = "zip"
    ) -> ImportBatch:
        batch = ImportBatch(
            batch_no=batch_no,
            batch_name=batch_name,
            uploader_org=uploader_org,
            uploader_id=uploader_id,
            source_type=source_type,
            status="wait_upload",
            review_status="pending"
        )
        return self.create(batch)

    def update_status(self, id: UUID, status: str) -> Optional[ImportBatch]:
        return self.update(id, {"status": status})

    def update_batch(self, id: UUID, data: dict) -> Optional[ImportBatch]:
        return self.update(id, data)

    def delete_batch(self, id: UUID) -> bool:
        return self.soft_delete(id)

    def list_batches(
        self,
        stock_status: str = None,
        review_status: str = None,
        uploader_org: str = None,
        keyword: str = None,
        page: int = 1,
        page_size: int = 20
    ):
        conditions = [ImportBatch.deleted_at.is_(None)]

        if stock_status == "未入库":
            conditions.append(ImportBatch.status.in_(["wait_upload", "uploading", "uploaded", "parsing", "pending_review", "in_review"]))
        elif stock_status == "已入库":
            conditions.append(ImportBatch.status == "in_stock")

        if review_status == "未质检":
            conditions.append(ImportBatch.review_status.in_(["pending"]))
        elif review_status == "质检中":
            conditions.append(ImportBatch.review_status == "in_progress")
        elif review_status == "已质检":
            conditions.append(ImportBatch.review_status.in_(["passed", "failed"]))

        if uploader_org:
            conditions.append(ImportBatch.uploader_org == uploader_org)
        if keyword:
            conditions.append(
                or_(
                    ImportBatch.batch_name.contains(keyword),
                    ImportBatch.batch_no.contains(keyword)
                )
            )

        q = self.session.query(ImportBatch).filter(and_(*conditions)).order_by(ImportBatch.created_at.desc())
        offset = (page - 1) * page_size
        q = q.offset(offset).limit(page_size)
        items = list(q.all())

        from sqlalchemy import func
        total = self.session.query(func.count()).select_from(ImportBatch).filter(and_(*conditions)).scalar()

        return items, total