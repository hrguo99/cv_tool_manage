from typing import Optional, List
from uuid import UUID
from sqlalchemy import and_
from sqlalchemy.orm import Session
from app.models.review_record import ReviewRecord
from app.repositories.base import BaseRepository


class ReviewRecordRepository(BaseRepository[ReviewRecord]):
    def __init__(self, session: Session):
        super().__init__(ReviewRecord, session)

    def find_by_id(self, id: UUID) -> Optional[ReviewRecord]:
        return self.get_by_id(id)

    def find_by_record_no(self, record_no: str) -> Optional[ReviewRecord]:
        return self.session.query(ReviewRecord).filter(
            ReviewRecord.record_no == record_no,
            ReviewRecord.deleted_at.is_(None)
        ).first()

    def create_record(
        self,
        record_no: str,
        batch_id: UUID,
        batch_name: str,
        uploader_org: str = None,
        image_count: int = 0,
        object_count: int = 0,
        sample_count: int = 0,
        reviewer_id: UUID = None,
        reviewer_name: str = None,
        reviewer_role: str = None,
        decision: str = None,
        reject_reason: str = None
    ) -> ReviewRecord:
        record = ReviewRecord(
            record_no=record_no,
            batch_id=batch_id,
            batch_name=batch_name,
            uploader_org=uploader_org,
            image_count=image_count,
            object_count=object_count,
            sample_count=sample_count,
            reviewer_id=reviewer_id,
            reviewer_name=reviewer_name,
            reviewer_role=reviewer_role,
            decision=decision,
            reject_reason=reject_reason,
            status="pending"
        )
        return self.create(record)

    def update_record(self, id: UUID, data: dict) -> Optional[ReviewRecord]:
        return self.update(id, data)

    def list_records(
        self,
        batch_id: UUID = None,
        page: int = 1,
        page_size: int = 20
    ):
        conditions = [ReviewRecord.deleted_at.is_(None)]

        if batch_id:
            conditions.append(ReviewRecord.batch_id == batch_id)

        q = self.session.query(ReviewRecord).filter(and_(*conditions)).order_by(ReviewRecord.created_at.desc())
        offset = (page - 1) * page_size
        q = q.offset(offset).limit(page_size)
        items = list(q.all())

        from sqlalchemy import func
        total = self.session.query(func.count()).select_from(ReviewRecord).filter(and_(*conditions)).scalar()

        return items, total