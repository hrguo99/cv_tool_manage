import uuid
from datetime import datetime
from sqlalchemy import Column, String, DateTime, Integer, BigInteger, Text
from sqlalchemy.dialects.postgresql import JSONB
from app.models.base import Base


class ImportBatch(Base):
    __tablename__ = "import_batches"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    batch_no = Column(String(50), unique=True, nullable=False)
    batch_name = Column(String(200), nullable=False)
    uploader_org = Column(String(200), nullable=True)
    uploader_id = Column(String(36), nullable=True)
    source_type = Column(String(50), nullable=True)
    status = Column(String(50), default="wait_upload")
    review_status = Column(String(50), default="pending")
    review_ratio = Column(Integer, default=10)
    sample_count = Column(Integer, default=0)
    passed_sample_count = Column(Integer, default=0)
    failed_sample_count = Column(Integer, default=0)
    image_count = Column(Integer, default=0)
    object_count = Column(Integer, default=0)
    class_count = Column(Integer, default=0)
    classes = Column(JSONB, default=list)
    parsed_pass_count = Column(Integer, default=0)
    parsed_warning_count = Column(Integer, default=0)
    file_key = Column(Text, nullable=True)
    file_size = Column(BigInteger, default=0)
    parse_warnings = Column(JSONB, default=list)
    stocked_at = Column(DateTime, nullable=True)
    review_finished_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    deleted_at = Column(DateTime, nullable=True)