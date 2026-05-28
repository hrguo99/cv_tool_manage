from typing import Optional, List
from uuid import UUID
from sqlalchemy import and_
from sqlalchemy.orm import Session
from app.models.dataset_version import DatasetVersion
from app.repositories.base import BaseRepository


class DatasetVersionRepository(BaseRepository[DatasetVersion]):
    def __init__(self, session: Session):
        super().__init__(DatasetVersion, session)

    def find_by_id(self, id: UUID) -> Optional[DatasetVersion]:
        return self.get_by_id(id)

    def find_by_version_no(self, version_no: str) -> Optional[DatasetVersion]:
        return self.session.query(DatasetVersion).filter(
            DatasetVersion.version_no == version_no,
            DatasetVersion.deleted_at.is_(None)
        ).first()

    def create_version(
        self,
        version_no: str,
        name: str,
        version: str,
        manifest,
        creator_id: UUID = None,
        creator_name: str = None,
        image_count: int = 0,
        object_count: int = 0,
        batch_count: int = 0,
        split_enabled: bool = False,
        split_counts=None,
        frozen_at=None
    ) -> DatasetVersion:
        import json
        manifest_str = json.dumps(manifest) if isinstance(manifest, dict) else manifest
        ver = DatasetVersion(
            version_no=version_no,
            name=name,
            version=version,
            manifest=manifest_str,
            creator_id=creator_id,
            creator_name=creator_name,
            image_count=image_count,
            object_count=object_count,
            batch_count=batch_count,
            split_enabled=split_enabled,
            split_counts=split_counts,
            frozen_at=frozen_at,
            status="frozen"
        )
        return self.create(ver)

    def update_version(self, id: UUID, data: dict) -> Optional[DatasetVersion]:
        return self.update(id, data)

    def delete_version(self, id: UUID) -> bool:
        return self.soft_delete(id)

    def list_versions(
        self,
        status: str = None,
        page: int = 1,
        page_size: int = 20
    ):
        conditions = [DatasetVersion.deleted_at.is_(None)]

        if status:
            conditions.append(DatasetVersion.status == status)

        q = self.session.query(DatasetVersion).filter(and_(*conditions)).order_by(DatasetVersion.created_at.desc())
        offset = (page - 1) * page_size
        q = q.offset(offset).limit(page_size)
        items = list(q.all())

        from sqlalchemy import func
        total = self.session.query(func.count()).select_from(DatasetVersion).filter(and_(*conditions)).scalar()

        return items, total

    def list_all_versions(self):
        return list(self.session.query(DatasetVersion).filter(
            DatasetVersion.deleted_at.is_(None)
        ).order_by(DatasetVersion.created_at.desc()).all())