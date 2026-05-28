from pydantic import BaseModel
from typing import Optional, List
from datetime import datetime


class SampleDecisionRequest(BaseModel):
    decision: str
    batchId: str = ""
    issueLevel: str = "none"
    note: str = ""


class BoxResponse(BaseModel):
    id: str
    label: str
    classId: Optional[int] = None
    x: float
    y: float
    w: float
    h: float
    anchor: dict = {}
    attributes: dict = {}
    description: str = ""


class SampleResponse(BaseModel):
    assetId: str
    fileName: str
    imageUrl: str
    thumbnailUrl: str
    width: int = 0
    height: int = 0
    boxes: List[BoxResponse] = []
    attrs: dict = {}
    descriptionAnnotations: List[dict] = []
    quality: str
    decision: str
    isSampled: bool = False


class ReviewSamplesResponse(BaseModel):
    batchId: str
    sampleCount: int
    samples: List[SampleResponse]


class ReviewRecordResponse(BaseModel):
    id: str
    recordNo: str
    batchId: str
    batchName: str
    uploaderOrg: Optional[str] = None
    imageCount: int
    objectCount: int
    sampleCount: int
    reviewedCount: int
    passCount: int
    failCount: int
    passRate: Optional[str] = None
    reviewerName: Optional[str] = None
    reviewerRole: Optional[str] = None
    status: str
    issueMessages: List[str] = []
    reviewedAt: Optional[datetime] = None
    decision: Optional[str] = None

    class Config:
        from_attributes = True


class StockInRequest(BaseModel):
    pass


class RejectDeleteRequest(BaseModel):
    reason: str