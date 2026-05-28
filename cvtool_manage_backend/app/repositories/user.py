from typing import Optional
from uuid import UUID
from sqlalchemy import select, and_, or_
from sqlalchemy.orm import Session
from app.models.user import User
from app.repositories.base import BaseRepository


class UserRepository(BaseRepository[User]):
    def __init__(self, session: Session):
        super().__init__(User, session)

    def find_by_username(self, username: str) -> Optional[User]:
        return self.session.query(User).filter(
            User.username == username,
            User.deleted_at.is_(None)
        ).first()

    def find_by_id(self, id: UUID) -> Optional[User]:
        # Always convert to string since our IDs are stored as strings, not UUIDs
        id_str = str(id)
        return self.session.query(User).filter(
            User.id == id_str,
            User.deleted_at.is_(None)
        ).first()

    def create_user(
        self, username: str, password_hash: str, name: str, role: str, unit_name: str = None, unit_id: UUID = None
    ) -> User:
        user = User(
            username=username,
            password_hash=password_hash,
            name=name,
            role=role,
            unit_name=unit_name,
            unit_id=unit_id,
            status="active"
        )
        return self.create(user)

    def update_user(self, id: UUID, data: dict) -> Optional[User]:
        return self.update(id, data)

    def delete_user(self, id: UUID) -> bool:
        return self.soft_delete(id)

    def list_users(
        self,
        role: str = None,
        unit_name: str = None,
        keyword: str = None,
        page: int = 1,
        page_size: int = 20
    ):
        conditions = [User.deleted_at.is_(None)]

        if role:
            conditions.append(User.role == role)
        if unit_name:
            conditions.append(User.unit_name == unit_name)
        if keyword:
            conditions.append(
                or_(
                    User.username.contains(keyword),
                    User.name.contains(keyword)
                )
            )

        q = self.session.query(User).filter(and_(*conditions)).order_by(User.created_at.desc())
        offset = (page - 1) * page_size
        q = q.offset(offset).limit(page_size)
        items = list(q.all())

        from sqlalchemy import func
        total = self.session.query(func.count()).select_from(User).filter(and_(*conditions)).scalar()

        return items, total