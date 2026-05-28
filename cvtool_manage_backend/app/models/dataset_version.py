import uuid
from datetime import datetime
from sqlalchemy import Column, String, DateTime, Integer, Boolean, Text
from app.models.base import Base


class DatasetVersion(Base):
    __tablename__ = "dataset_versions"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    version_no = Column(String(50), unique=True, nullable=False)
    name = Column(String(200), nullable=False)
    version = Column(String(50), nullable=False)
    status = Column(String(50), default="active")
    image_count = Column(Integer, default=0)
    object_count = Column(Integer, default=0)
    batch_count = Column(Integer, default=0)
    split_enabled = Column(Boolean, default=False)
    split_counts = Column(Text, nullable=True)
    manifest = Column(Text, nullable=False)
    creator_id = Column(String(36), nullable=True)
    creator_name = Column(String(100), nullable=True)
    frozen_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    deleted_at = Column(DateTime, nullable=True)