from pydantic import BaseModel
from typing import Optional
from datetime import datetime


class UserCreate(BaseModel):
    username: str
    password: str
    name: str
    role: str
    unitName: Optional[str] = None


class UserUpdate(BaseModel):
    name: Optional[str] = None
    role: Optional[str] = None
    unitName: Optional[str] = None
    status: Optional[str] = None


class UserResponse(BaseModel):
    id: str
    username: str
    name: str
    role: str
    unitName: Optional[str] = None
    status: str
    createdAt: Optional[datetime] = None

    class Config:
        from_attributes = True