from fastapi import APIRouter, Depends, HTTPException, Query
from typing import Optional
from uuid import UUID
from sqlalchemy.orm import Session
import json
from app.core.database import get_db
from app.schemas.dataset_version import (
    DatasetVersionCreate, DatasetVersionResponse, DatasetVersionUpdate
)
from app.schemas.common import PageResponse
from pydantic import BaseModel
from typing import Optional, List, Dict
from app.repositories.dataset_version import DatasetVersionRepository
from app.services.dataset_service import DatasetService

router = APIRouter(prefix="/dataset-versions", tags=["数据集版本"])


@router.get("", response_model=PageResponse[DatasetVersionResponse])
async def list_versions(
    status: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    pageSize: int = Query(20, ge=1, le=500),
    db: Session = Depends(get_db)
):
    repo = DatasetVersionRepository(db)
    items, total = repo.list_versions(status=status, page=page, page_size=pageSize)
    db.commit()
    return {
        "items": [DatasetVersionResponse(
            id=str(v.id),
            versionNo=v.version_no,
            name=v.name,
            version=v.version,
            status=v.status,
            imageCount=v.image_count or 0,
            objectCount=v.object_count or 0,
            batchCount=v.batch_count or 0,
            splitEnabled=v.split_enabled or False,
            splitCounts=json.loads(v.split_counts) if v.split_counts else None,
            createdAt=v.created_at
        ) for v in items],
        "page": page,
        "pageSize": pageSize,
        "total": total,
        "hasMore": page * pageSize < total
    }


@router.get("/all")
async def list_all_versions(db: Session = Depends(get_db)):
    import json
    repo = DatasetVersionRepository(db)
    versions = repo.list_all_versions()
    return {
        "items": [{
            "id": str(v.id),
            "versionNo": v.version_no,
            "name": v.name,
            "version": v.version,
            "status": v.status,
            "imageCount": v.image_count or 0,
            "objectCount": v.object_count or 0,
            "batchCount": v.batch_count or 0,
            "splitEnabled": v.split_enabled or False,
            "splitCounts": json.loads(v.split_counts) if v.split_counts else None,
            "manifest": json.loads(v.manifest) if v.manifest else {},
            "createdAt": v.created_at.isoformat() if v.created_at else None,
        } for v in versions],
        "total": len(versions)
    }


@router.post("", response_model=DatasetVersionResponse)
async def create_version(
    request: DatasetVersionCreate,
    db: Session = Depends(get_db)
):
    import uuid
    import json
    from datetime import datetime
    from app.repositories.asset import AssetRepository
    from app.repositories.batch import BatchRepository

    repo = DatasetVersionRepository(db)
    asset_repo = AssetRepository(db)
    batch_repo = BatchRepository(db)

    # Validate batchIds exist
    valid_batch_ids = []
    for batch_id in request.batchIds:
        batch = batch_repo.find_by_id(uuid.UUID(batch_id))
        if batch and batch.deleted_at is None:
            valid_batch_ids.append(batch_id)

    # Validate assetIds exist
    valid_asset_ids = []
    for asset_id in request.assetIds:
        asset = asset_repo.find_by_id(uuid.UUID(asset_id))
        if asset and asset.deleted_at is None:
            valid_asset_ids.append(asset_id)

    version_no = f"DSV-{datetime.now().strftime('%Y%m%d')}-{uuid.uuid4().hex[:8].upper()}"

    split_cfg = request.splitConfig or {"train": 80, "val": 10, "test": 10}
    split_counts = request.splitCounts if request.splitCounts else (
        {
            "train": {"count": 0, "ratio": split_cfg.get("train", 80), "objects": 0},
            "val": {"count": 0, "ratio": split_cfg.get("val", 10), "objects": 0},
            "test": {"count": 0, "ratio": split_cfg.get("test", 10), "objects": 0}
        } if request.splitEnabled else None
    )

    manifest = {
        "asset_ids": valid_asset_ids,
        "batch_ids": valid_batch_ids,
        "filters": request.filters,
        "export_structure": "train_val_test" if request.splitEnabled else "single_folder",
        "selected_classes": request.selectedClasses or [],
        "split_enabled": request.splitEnabled,
        "split": split_cfg if request.splitEnabled else None,
        "selected_image_count": request.imageCount,
        "selected_object_count": request.objectCount,
        "name": request.name,
        "version": request.version,
    }

    version = repo.create_version(
        version_no=version_no,
        name=request.name,
        version=request.version,
        manifest=json.dumps(manifest),
        image_count=request.imageCount or 0,
        object_count=request.objectCount or 0,
        batch_count=len(valid_batch_ids),
        split_enabled=request.splitEnabled,
        split_counts=json.dumps(split_counts) if split_counts else None,
        frozen_at=datetime.utcnow() if request.splitEnabled else None,
    )
    db.commit()
    return DatasetVersionResponse(
        id=str(version.id),
        versionNo=version.version_no,
        name=version.name,
        version=version.version,
        status=version.status,
        imageCount=version.image_count,
        objectCount=version.object_count,
        batchCount=version.batch_count,
        splitEnabled=version.split_enabled,
        splitCounts=json.loads(version.split_counts) if version.split_counts else None,
        createdAt=version.created_at
    )


@router.get("/{version_id}", response_model=DatasetVersionResponse)
async def get_version(version_id: UUID, db: Session = Depends(get_db)):
    repo = DatasetVersionRepository(db)
    version = repo.find_by_id(version_id)
    if not version:
        raise HTTPException(status_code=404, detail="版本不存在")
    return DatasetVersionResponse(
        id=str(version.id),
        versionNo=version.version_no,
        name=version.name,
        version=version.version,
        status=version.status,
        imageCount=version.image_count or 0,
        objectCount=version.object_count or 0,
        batchCount=version.batch_count or 0,
        splitEnabled=version.split_enabled or False,
        splitCounts=json.loads(version.split_counts) if version.split_counts else None,
        createdAt=version.created_at
    )


@router.patch("/{version_id}")
async def update_version(
    version_id: UUID,
    request: DatasetVersionUpdate,
    db: Session = Depends(get_db)
):
    repo = DatasetVersionRepository(db)
    version = repo.find_by_id(version_id)
    if not version:
        raise HTTPException(status_code=404, detail="版本不存在")
    data = request.model_dump(exclude_unset=True)
    updated = repo.update_version(version_id, data)
    db.commit()
    if not updated:
        raise HTTPException(status_code=404, detail="版本不存在")
    return {"code": 0, "message": "ok", "data": {"id": str(updated.id)}}


class DatasetPreviewRequest(BaseModel):
    batchIds: List[str] = []
    filters: dict = {}
    selectedClasses: List[str] = []
    splitConfig: Optional[Dict[str, int]] = None
    splitEnabled: bool = False
    distributionMetric: str = "targets"  # "targets" or "images"


@router.post("/preview")
async def preview_dataset(
    request: DatasetPreviewRequest,
    db: Session = Depends(get_db)
):
    """Preview dataset build result without creating a version."""
    service = DatasetService(db)
    result = service.preview_dataset(
        batch_ids=request.batchIds,
        filters=request.filters,
        selected_classes=request.selectedClasses,
        split_config=request.splitConfig,
        split_enabled=request.splitEnabled,
        distribution_metric=request.distributionMetric,
    )
    return result


@router.delete("/{version_id}")
async def delete_version(version_id: UUID, db: Session = Depends(get_db)):
    repo = DatasetVersionRepository(db)
    version = repo.find_by_id(version_id)
    if not version:
        raise HTTPException(status_code=404, detail="版本不存在")
    success = repo.delete_version(version_id)
    db.commit()
    if not success:
        raise HTTPException(status_code=404, detail="版本不存在")
    return {"code": 0, "message": "ok", "data": None}


@router.get("/{version_id}/stats")
async def get_version_stats(version_id: UUID, db: Session = Depends(get_db)):
    """获取数据集版本的统计信息：资产数、标注框数、类别分布、单位分布"""
    from sqlalchemy import func, distinct
    from app.models.annotation import Asset, Annotation

    repo = DatasetVersionRepository(db)
    version = repo.find_by_id(version_id)
    if not version:
        raise HTTPException(status_code=404, detail="版本不存在")

    manifest = json.loads(version.manifest) if version.manifest else {}
    asset_ids = manifest.get("asset_ids", [])
    batch_ids = manifest.get("batch_ids", [])
    selected_classes = manifest.get("selected_classes", [])

    # Build matching asset subquery
    base_q = db.query(Asset.id).filter(Asset.deleted_at.is_(None))

    if asset_ids:
        base_q = base_q.filter(Asset.id.in_(asset_ids))
    elif batch_ids:
        base_q = base_q.filter(Asset.batch_id.in_(batch_ids))

    if selected_classes:
        base_q = base_q.filter(
            Asset.id.in_(
                db.query(Annotation.asset_id).filter(
                    Annotation.deleted_at.is_(None),
                    Annotation.class_name.in_(selected_classes),
                )
            )
        )

    matching_sub = base_q.subquery()
    asset_count = db.query(func.count(matching_sub.c.id)).scalar() or 0

    # Class distribution
    class_rows = db.query(
        Annotation.class_name, func.count(Annotation.id)
    ).filter(
        Annotation.deleted_at.is_(None),
        Annotation.class_name.isnot(None),
        Annotation.asset_id.in_(matching_sub),
    ).group_by(Annotation.class_name).all()

    object_count = sum(r[1] for r in class_rows)

    # Unit distribution
    unit_rows = db.query(
        Asset.uploader_org, func.count(Asset.id)
    ).filter(
        Asset.id.in_(matching_sub),
        Asset.deleted_at.is_(None),
        Asset.uploader_org.isnot(None),
    ).group_by(Asset.uploader_org).all()

    return {
        "assetCount": asset_count,
        "objectCount": object_count,
        "classes": [{"name": r[0], "count": r[1]} for r in class_rows],
        "units": [{"name": r[0], "count": r[1]} for r in unit_rows],
    }