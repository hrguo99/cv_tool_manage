from fastapi import APIRouter, Depends, HTTPException, Query
from typing import Optional
from uuid import UUID
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.schemas.unit import UnitCreate, UnitUpdate, UnitResponse
from app.schemas.common import PageResponse
from app.repositories.unit import UnitRepository

router = APIRouter(prefix="/units", tags=["单位管理"])


@router.get("", response_model=PageResponse[UnitResponse])
async def list_units(
    status: Optional[str] = Query(None),
    keyword: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    pageSize: int = Query(20, ge=1, le=500),
    db: Session = Depends(get_db)
):
    repo = UnitRepository(db)
    items, total = repo.list_units(status=status, keyword=keyword, page=page, page_size=pageSize)
    db.commit()
    return {
        "items": [UnitResponse(
            id=str(u.id),
            name=u.name,
            level1=u.level1,
            level2=u.level2,
            level3=u.level3,
            level4=u.level4,
            fullName=u.full_name,
            parentId=str(u.parent_id) if u.parent_id else None,
            contact=u.contact,
            description=u.description,
            status=u.status,
            createdAt=u.created_at
        ) for u in items],
        "page": page,
        "pageSize": pageSize,
        "total": total,
        "hasMore": page * pageSize < total
    }


@router.post("", response_model=UnitResponse)
async def create_unit(request: UnitCreate, db: Session = Depends(get_db)):
    repo = UnitRepository(db)
    name, full_name = repo.compute_name_and_full_name(
        request.level1, request.level2, request.level3, request.level4
    )
    unit = repo.create_unit(
        name=name,
        full_name=full_name,
        level1=request.level1,
        level2=request.level2,
        level3=request.level3,
        level4=request.level4,
        contact=request.contact,
        description=request.description
    )
    db.commit()
    return UnitResponse(
        id=str(unit.id),
        name=unit.name,
        level1=unit.level1,
        level2=unit.level2,
        level3=unit.level3,
        level4=unit.level4,
        fullName=unit.full_name,
        parentId=str(unit.parent_id) if unit.parent_id else None,
        contact=unit.contact,
        description=unit.description,
        status=unit.status,
        createdAt=unit.created_at
    )


@router.delete("/{unit_id}")
async def delete_unit(unit_id: UUID, db: Session = Depends(get_db)):
    repo = UnitRepository(db)
    success = repo.delete_unit(unit_id)
    db.commit()
    if not success:
        raise HTTPException(status_code=404, detail="单位不存在")
    return {"code": 0, "message": "ok", "data": None}