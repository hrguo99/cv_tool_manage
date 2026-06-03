from typing import Optional, List
from uuid import UUID
from sqlalchemy import select, and_
from sqlalchemy.orm import Session
from app.models.unit import Unit
from app.repositories.base import BaseRepository


class UnitRepository(BaseRepository[Unit]):
    def __init__(self, session: Session):
        super().__init__(Unit, session)

    def find_by_id(self, id: UUID) -> Optional[Unit]:
        return self.get_by_id(id)

    def create_unit(
        self,
        name: str,
        level1: str = None,
        level2: str = None,
        level3: str = None,
        level4: str = None,
        full_name: str = None,
        contact: str = None,
        description: str = None,
        parent_id: UUID = None
    ) -> Unit:
        unit = Unit(
            name=name,
            level1=level1,
            level2=level2,
            level3=level3,
            level4=level4,
            full_name=full_name,
            contact=contact,
            description=description,
            parent_id=parent_id,
            status="active"
        )
        return self.create(unit)

    def update_unit(self, id: UUID, data: dict) -> Optional[Unit]:
        return self.update(id, data)

    def delete_unit(self, id: UUID) -> bool:
        return self.soft_delete(id)

    def list_units(
        self,
        status: str = None,
        keyword: str = None,
        page: int = 1,
        page_size: int = 20
    ):
        conditions = [Unit.deleted_at.is_(None)]

        if status:
            conditions.append(Unit.status == status)
        if keyword:
            conditions.append(
                or_(
                    Unit.name.contains(keyword),
                    Unit.full_name.contains(keyword)
                )
            )

        q = self.session.query(Unit).filter(and_(*conditions)).order_by(Unit.created_at.desc())
        offset = (page - 1) * page_size
        q = q.offset(offset).limit(page_size)
        items = list(q.all())

        from sqlalchemy import func
        total = self.session.query(func.count()).select_from(Unit).filter(and_(*conditions)).scalar()

        return items, total

    def compute_name_and_full_name(self, level1, level2, level3, level4):
        levels = [l for l in [level1, level2, level3, level4] if l]
        full_name = " / ".join(levels) if levels else None
        name = levels[-1] if levels else None
        return name, full_name