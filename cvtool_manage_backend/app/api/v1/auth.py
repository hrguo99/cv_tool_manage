from fastapi import APIRouter, Depends, HTTPException, Header
from typing import Optional
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.security import decode_access_token
from app.schemas.auth import LoginRequest, LoginResponse, UserResponse
from app.services.auth import AuthService

router = APIRouter(prefix="/auth", tags=["认证"])


async def get_current_user_id(authorization: str = Header(None)) -> Optional[str]:
    if not authorization or not authorization.startswith("Bearer "):
        return None
    token = authorization[7:]
    payload = decode_access_token(token)
    return payload.get("sub") if payload else None


@router.post("/login", response_model=LoginResponse)
async def login(request: LoginRequest, db: Session = Depends(get_db)):
    service = AuthService(db)
    result = service.login(request.username, request.password)
    if not result:
        raise HTTPException(status_code=401, detail="账号或密码错误")
    return result


@router.get("/me", response_model=UserResponse)
async def get_me(authorization: str = Header(None), db: Session = Depends(get_db)):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="未登录")
    token = authorization[7:]
    service = AuthService(db)
    user = service.get_current_user(token)
    if not user:
        raise HTTPException(status_code=401, detail="token失效")
    return user


@router.post("/logout")
async def logout():
    return {"code": 0, "message": "ok", "data": None}