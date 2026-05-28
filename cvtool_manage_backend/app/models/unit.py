import uuid
from datetime import datetime
from sqlalchemy import Column, String, DateTime, Text
from app.models.base import Base


class Unit(Base):
    __tablename__ = "units"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    name = Column(String(100), nullable=False)
    level1 = Column(String(100), nullable=True)
    level2 = Column(String(100), nullable=True)
    level3 = Column(String(100), nullable=True)
    level4 = Column(String(100), nullable=True)
    full_name = Column(String(500), nullable=True)
    parent_id = Column(String(36), nullable=True)
    contact = Column(String(100), nullable=True)
    description = Column(Text, nullable=True)
    status = Column(String(20), default="active")
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    deleted_at = Column(DateTime, nullable=True)