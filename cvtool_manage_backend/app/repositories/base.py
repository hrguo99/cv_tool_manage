from typing import Generic, TypeVar, Type, Optional, List, Any
from uuid import UUID
from sqlalchemy import select, func, and_, or_
from sqlalchemy.orm import Session
from app.models.base import Base

ModelType = TypeVar("ModelType", bound=Base)


class BaseRepository(Generic[ModelType]):
    def __init__(self, model: Type[ModelType], session: Session):
        self.model = model
        self.session = session

    def get_by_id(self, id: UUID) -> Optional[ModelType]:
        # Convert UUID to string if needed, since our IDs are stored as strings
        id_str = str(id) if isinstance(id, UUID) else id
        return self.session.query(self.model).filter(
            and_(self.model.id == id_str, self.model.deleted_at.is_(None))
        ).first()

    def create(self, obj: ModelType) -> ModelType:
        self.session.add(obj)
        self.session.flush()
        self.session.refresh(obj)
        return obj

    def update(self, id: UUID, data: dict) -> Optional[ModelType]:
        obj = self.get_by_id(id)
        if obj:
            # Map camelCase keys to snake_case for database model
            key_mapping = {}
            for key, value in data.items():
                mapped_key = self._camel_to_snake(key) if hasattr(obj, self._camel_to_snake(key)) else key
                if hasattr(obj, mapped_key):
                    setattr(obj, mapped_key, value)
                elif hasattr(obj, key):
                    setattr(obj, key, value)
            self.session.flush()
            self.session.refresh(obj)
        return obj

    @staticmethod
    def _camel_to_snake(name: str) -> str:
        import re
        s1 = re.sub('(.)([A-Z][a-z]+)', r'\1_\2', name)
        return re.sub('([a-z0-9])([A-Z])', r'\1_\2', s1).lower()

    def delete(self, id: UUID) -> bool:
        obj = self.get_by_id(id)
        if obj:
            self.session.delete(obj)
            return True
        return False

    def soft_delete(self, id: UUID) -> bool:
        obj = self.get_by_id(id)
        if obj:
            obj.deleted_at = func.now()
            self.session.flush()
            return True
        return False

    def find_page(
        self,
        query: dict = None,
        order_by: str = None,
        page: int = 1,
        page_size: int = 20
    ) -> tuple[List[ModelType], int]:
        query = query or {}
        conditions = [self.model.deleted_at.is_(None)]

        for key, value in query.items():
            if hasattr(self.model, key) and value is not None:
                conditions.append(getattr(self.model, key) == value)

        q = self.session.query(self.model).filter(and_(*conditions))

        if order_by:
            q = q.order_by(order_by)
        else:
            q = q.order_by(self.model.created_at.desc())

        offset = (page - 1) * page_size
        q = q.offset(offset).limit(page_size)
        items = list(q.all())

        total = self.session.query(func.count()).select_from(self.model).filter(and_(*conditions)).scalar()

        return items, total