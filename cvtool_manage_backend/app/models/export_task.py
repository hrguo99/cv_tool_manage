import uuid
from datetime import datetime
from sqlalchemy import Column, String, DateTime, Integer, BigInteger, Boolean, Text
from app.models.base import Base


class ExportTask(Base):
    __tablename__ = "export_tasks"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    task_no = Column(String(50), unique=True, nullable=False)
    dataset_version_id = Column(String(36), nullable=True)
    dataset_version_name = Column(String(200), nullable=True)
    export_type = Column(String(50), nullable=True)
    file_name = Column(String(255), nullable=True)
    file_key = Column(String(500), nullable=True)
    file_size = Column(BigInteger, default=0)
    asset_count = Column(Integer, default=0)
    object_count = Column(Integer, default=0)
    split_enabled = Column(Boolean, default=False)
    export_structure = Column(String(50), nullable=True)
    split_counts = Column(Text, nullable=True)
    export_unit = Column(String(200), nullable=True)
    exporter_id = Column(String(36), nullable=True)
    exporter_name = Column(String(100), nullable=True)
    export_time = Column(DateTime, nullable=True)
    status = Column(String(50), default="pending")
    error_message = Column(Text, nullable=True)
    filters = Column(Text, nullable=True)
    data_preview = Column(Text, nullable=True)
    completed_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    deleted_at = Column(DateTime, nullable=True)