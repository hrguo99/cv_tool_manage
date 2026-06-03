from pydantic import BaseModel
from typing import Optional, List
from datetime import datetime


class BoxResponse(BaseModel):
    id: Optional[str] = None
    classId: int
    label: str
    x: float
    y: float
    w: float
    h: float
    color: Optional[str] = None


class AssetResponse(BaseModel):
    id: str
    fileName: str
    thumbnailUrl: Optional[str] = None
    batchName: Optional[str] = None
    uploaderOrg: Optional[str] = None
    classNames: List[str] = []
    objectCount: int
    quality: str
    attrs: dict = {}
    imageUrl: Optional[str] = None
    width: Optional[int] = None
    height: Optional[int] = None
    boxes: List[BoxResponse] = []
    imageAttributes: dict = {}
    targetAttributes: List[dict] = []

    class Config:
        from_attributes = True


class AssetListItem(BaseModel):
    id: str
    asset_no: str
    fileName: str
    thumbnailUrl: Optional[str] = None
    imageUrl: Optional[str] = None
    batchId: Optional[str] = None
    batchName: Optional[str] = None
    uploaderOrg: Optional[str] = None
    classNames: List[str] = []
    objectCount: int
    quality: str
    attrs: dict = {}
    boxes: List[dict] = []
    yoloObjectCount: Optional[int] = None

    class Config:
        from_attributes = True


class AssetUpdate(BaseModel):
    attrs: Optional[dict] = None
    boxes: Optional[List[BoxResponse]] = None