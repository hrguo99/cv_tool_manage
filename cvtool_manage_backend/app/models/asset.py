import uuid
from datetime import datetime
from sqlalchemy import Column, String, DateTime, Integer, Boolean, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import relationship
from app.models.base import Base


class PendingAsset(Base):
    __tablename__ = "pending_assets"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    asset_no = Column(String(50), unique=True, nullable=False)
    batch_id = Column(String(36), nullable=False)
    file_name = Column(String(255), nullable=False)
    original_path = Column(String(500), nullable=True)
    width = Column(Integer, nullable=True)
    height = Column(Integer, nullable=True)
    image_key = Column(String(500), nullable=True)
    quality = Column(String(20), nullable=True)
    issues = Column(JSONB, default=list)
    image_attributes = Column(JSONB, default=dict)
    is_sampled = Column(Boolean, default=False)
    sample_decision = Column(String(20), nullable=True)
    review_status = Column(String(20), default="pending")
    reviewer_id = Column(String(36), nullable=True)
    reviewed_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    deleted_at = Column(DateTime, nullable=True)


class PendingAnnotation(Base):
    __tablename__ = "pending_annotations"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    asset_id = Column(String(36), nullable=False)
    annotation_type = Column(String(20), nullable=True)
    class_id = Column(Integer, nullable=True)
    class_name = Column(String(100), nullable=True)
    label = Column(String(100), nullable=True)
    x = Column(String(20), nullable=True)
    y = Column(String(20), nullable=True)
    w = Column(String(20), nullable=True)
    h = Column(String(20), nullable=True)
    yolo_raw = Column(Text, nullable=True)
    attributes = Column(JSONB, default=dict)
    description = Column(Text, nullable=True)
    bbox_index = Column(Integer, nullable=True)
    target_id = Column(String(50), nullable=True)
    anchor = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    deleted_at = Column(DateTime, nullable=True)