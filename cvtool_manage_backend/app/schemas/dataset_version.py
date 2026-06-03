from pydantic import BaseModel
from typing import Optional, List, Dict
from datetime import datetime


class SplitCounts(BaseModel):
    train: dict = {}
    val: dict = {}
    test: dict = {}


class DatasetVersionCreate(BaseModel):
    name: str
    version: str
    batchIds: List[str] = []
    filters: dict = {}
    splitEnabled: bool = False
    splitRatios: Dict[str, int] = {"train": 80, "val": 10, "test": 10}
    assetIds: List[str] = []
    selectedClasses: List[str] = []
    splitConfig: Optional[Dict[str, int]] = None
    imageCount: int = 0
    objectCount: int = 0
    splitCounts: Optional[dict] = None


class DatasetVersionResponse(BaseModel):
    id: str
    versionNo: str
    name: str
    version: str
    status: str
    imageCount: int
    objectCount: int
    batchCount: int
    splitEnabled: bool
    splitCounts: Optional[dict] = None
    createdAt: Optional[datetime] = None

    class Config:
        from_attributes = True


class DatasetVersionUpdate(BaseModel):
    status: Optional[str] = None