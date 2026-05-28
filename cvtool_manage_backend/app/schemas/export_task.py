from pydantic import BaseModel
from typing import Optional, List
from datetime import datetime


class ExportTaskCreate(BaseModel):
    datasetVersionId: str
    type: str = "yolo_zip"
    exportUnit: Optional[str] = None
    exporter: Optional[str] = None
    exportTime: Optional[datetime] = None


class ExportTaskResponse(BaseModel):
    id: str
    taskNo: str
    datasetVersionId: Optional[str] = None
    datasetVersionName: Optional[str] = None
    exportType: str
    fileName: Optional[str] = None
    assetCount: int
    objectCount: int
    splitEnabled: bool
    exportStructure: Optional[str] = None
    exportUnit: Optional[str] = None
    exporterName: Optional[str] = None
    exportTime: Optional[datetime] = None
    status: str
    createdAt: Optional[datetime] = None

    class Config:
        from_attributes = True


class ExportTaskListItem(BaseModel):
    id: str
    taskNo: str
    datasetVersionName: Optional[str] = None
    exportType: str
    fileName: Optional[str] = None
    assetCount: int
    objectCount: int = 0
    status: str
    exportUnit: Optional[str] = None
    exporterName: Optional[str] = None
    exportTime: Optional[datetime] = None
    createdAt: Optional[datetime] = None

    class Config:
        from_attributes = True


class YoloExportRequest(BaseModel):
    datasetVersionId: Optional[str] = None
    assetIds: Optional[List[str]] = None
    meta: Optional[dict] = None
    exportUnit: Optional[str] = None
    exporter: Optional[str] = None
    exportTime: Optional[datetime] = None
    splitEnabled: bool = False
    splitCounts: Optional[dict] = None


class ManifestExportRequest(BaseModel):
    datasetVersionId: Optional[str] = None
    assetIds: Optional[List[str]] = None
    meta: Optional[dict] = None
    exportUnit: Optional[str] = None
    exporter: Optional[str] = None
    exportTime: Optional[datetime] = None


class AttributesExportRequest(BaseModel):
    datasetVersionId: Optional[str] = None
    assetIds: Optional[List[str]] = None
    meta: Optional[dict] = None