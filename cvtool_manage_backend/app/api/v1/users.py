from fastapi import APIRouter, Depends, HTTPException, Query
from typing import Optional
from uuid import UUID
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.security import get_password_hash
from app.schemas.user import UserCreate, UserUpdate, UserResponse
from app.schemas.common import PageResponse
from app.repositories.user import UserRepository

router = APIRouter(prefix="/users", tags=["用户管理"])


@router.get("", response_model=PageResponse[UserResponse])
async def list_users(
    role: Optional[str] = Query(None),
    unitName: Optional[str] = Query(None),
    keyword: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    pageSize: int = Query(20, ge=1, le=500),
    db: Session = Depends(get_db)
):
    repo = UserRepository(db)
    items, total = repo.list_users(
        role=role, unit_name=unitName, keyword=keyword, page=page, page_size=pageSize
    )
    db.commit()
    return {
        "items": [UserResponse(
            id=str(u.id),
            username=u.username,
            name=u.name,
            role=u.role,
            unitName=u.unit_name,
            status=u.status,
            createdAt=u.created_at
        ) for u in items],
        "page": page,
        "pageSize": pageSize,
        "total": total,
        "hasMore": page * pageSize < total
    }


@router.post("", response_model=UserResponse)
async def create_user(request: UserCreate, db: Session = Depends(get_db)):
    repo = UserRepository(db)
    existing = repo.find_by_username(request.username)
    if existing:
        raise HTTPException(status_code=409, detail="用户名已存在")

    user = repo.create_user(
        username=request.username,
        password_hash=get_password_hash(request.password),
        name=request.name,
        role=request.role,
        unit_name=request.unitName
    )
    db.commit()
    return UserResponse(
        id=str(user.id),
        username=user.username,
        name=user.name,
        role=user.role,
        unitName=user.unit_name,
        status=user.status,
        createdAt=user.created_at
    )


@router.patch("/{user_id}", response_model=UserResponse)
async def update_user(
    user_id: UUID,
    request: UserUpdate,
    db: Session = Depends(get_db)
):
    repo = UserRepository(db)
    data = request.model_dump(exclude_unset=True)
    if "password" in data:
        data["password_hash"] = get_password_hash(data.pop("password"))
    user = repo.update_user(user_id, data)
    db.commit()
    if not user:
        raise HTTPException(status_code=404, detail="用户不存在")
    return UserResponse(
        id=str(user.id),
        username=user.username,
        name=user.name,
        role=user.role,
        unitName=user.unit_name,
        status=user.status,
        createdAt=user.created_at
    )


@router.delete("/{user_id}")
async def delete_user(user_id: UUID, db: Session = Depends(get_db)):
    repo = UserRepository(db)
    success = repo.delete_user(user_id)
    db.commit()
    if not success:
        raise HTTPException(status_code=404, detail="用户不存在")
    return {"code": 0, "message": "ok", "data": None}