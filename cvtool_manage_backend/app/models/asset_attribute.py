import uuid
from datetime import datetime
from sqlalchemy import Column, String, DateTime
from sqlalchemy.dialects.postgresql import JSONB
from app.models.base import Base


class AssetAttribute(Base):
    __tablename__ = "asset_attributes"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    asset_id = Column(String(36), nullable=False, index=True)
    environment = Column(String(100), default='')
    weather = Column(String(100), default='')
    light_condition = Column(String(100), default='')
    scene = Column(String(100), default='')
    raw_attributes = Column(JSONB, default=dict)
    extra_attributes = Column(JSONB, default=dict)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    deleted_at = Column(DateTime, nullable=True)