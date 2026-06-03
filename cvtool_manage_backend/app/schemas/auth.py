from pydantic import BaseModel
from typing import Optional


class LoginRequest(BaseModel):
    username: str
    password: str


class TokenResponse(BaseModel):
    token: str
    expiresIn: int = 86400
    user: "UserResponse"


class UserResponse(BaseModel):
    id: str
    username: str
    name: str
    role: str
    unitName: Optional[str] = None
    permissions: list[str] = []

    class Config:
        from_attributes = True


class LoginResponse(BaseModel):
    token: str
    expiresIn: int
    user: UserResponse