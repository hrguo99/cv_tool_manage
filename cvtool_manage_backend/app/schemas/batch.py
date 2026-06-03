from pydantic import BaseModel
from typing import Optional, List
from datetime import datetime


class BatchCreate(BaseModel):
    batchName: str
    uploaderOrg: Optional[str] = None
    sourceType: Optional[str] = "zip"


class BatchResponse(BaseModel):
    id: str
    batchNo: str
    batchName: str
    uploaderOrg: Optional[str] = None
    sourceType: Optional[str] = None
    status: str
    reviewStatus: str
    reviewRatio: int
    sampleCount: int
    passedSampleCount: int
    failedSampleCount: int
    imageCount: int
    objectCount: int
    classCount: int
    parsedPassCount: int = 0
    parsedWarningCount: int = 0
    parsedFailCount: int = 0
    stockStatus: Optional[str] = None
    createdAt: Optional[datetime] = None

    class Config:
        from_attributes = True


class BatchListItem(BaseModel):
    id: str
    batchNo: str
    batchName: str
    uploaderOrg: Optional[str] = None
    sourceType: Optional[str] = None
    imageCount: int
    objectCount: int
    classCount: int = 0
    parsedPassCount: int = 0
    parsedWarningCount: int = 0
    parsedFailCount: int = 0
    stockStatus: str
    reviewStatus: str
    reviewRatio: int
    sampleCount: int
    passedSampleCount: int
    failedSampleCount: int
    status: str
    createdAt: Optional[datetime] = None

    class Config:
        from_attributes = True


class BatchDetailResponse(BatchResponse):
    classes: List[str] = []
    parseWarnings: List[str] = []


class ParseResult(BaseModel):
    batchId: str
    status: str
    imageCount: int
    objectCount: int
    classCount: int
    warnings: List[str] = []


class ReviewConfigUpdate(BaseModel):
    reviewRatio: int