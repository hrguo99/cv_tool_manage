import uuid
from datetime import datetime
from sqlalchemy import Column, String, DateTime, Integer, Text
from app.models.base import Base


class ReviewRecord(Base):
    __tablename__ = "review_records"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    record_no = Column(String(50), unique=True, nullable=False)
    batch_id = Column(String(36), nullable=False)
    batch_name = Column(String(200), nullable=True)
    uploader_org = Column(String(200), nullable=True)
    image_count = Column(Integer, default=0)
    object_count = Column(Integer, default=0)
    sample_count = Column(Integer, default=0)
    reviewed_count = Column(Integer, default=0)
    pass_count = Column(Integer, default=0)
    fail_count = Column(Integer, default=0)
    pass_rate = Column(String(10), nullable=True)
    sample_asset_ids = Column(Text, default="[]")
    sample_files = Column(Text, default="[]")
    sample_decisions = Column(Text, default="[]")
    reviewer_id = Column(String(36), nullable=True)
    reviewer_name = Column(String(100), nullable=True)
    reviewer_role = Column(String(50), nullable=True)
    status = Column(String(50), nullable=True)
    issue_messages = Column(Text, default="[]")
    reviewed_at = Column(DateTime, nullable=True)
    decision = Column(String(20), nullable=True)
    reject_reason = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    deleted_at = Column(DateTime, nullable=True)