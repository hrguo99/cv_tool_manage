from pydantic import BaseModel
from typing import Optional, List
from datetime import datetime


class UnitCreate(BaseModel):
    level1: Optional[str] = None
    level2: Optional[str] = None
    level3: Optional[str] = None
    level4: Optional[str] = None
    contact: Optional[str] = None
    description: Optional[str] = None


class UnitUpdate(BaseModel):
    level1: Optional[str] = None
    level2: Optional[str] = None
    level3: Optional[str] = None
    level4: Optional[str] = None
    contact: Optional[str] = None
    description: Optional[str] = None
    status: Optional[str] = None


class UnitResponse(BaseModel):
    id: str
    name: str
    level1: Optional[str] = None
    level2: Optional[str] = None
    level3: Optional[str] = None
    level4: Optional[str] = None
    fullName: Optional[str] = None
    parentId: Optional[str] = None
    contact: Optional[str] = None
    description: Optional[str] = None
    status: str
    createdAt: Optional[datetime] = None

    class Config:
        from_attributes = True