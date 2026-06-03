from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File, Request
from typing import Optional, List
from uuid import UUID
from sqlalchemy.orm import Session
from sqlalchemy import func
from app.core.database import get_db
from app.core.logging_config import get_logger
from app.schemas.batch import (
    BatchCreate, BatchResponse, BatchListItem, BatchDetailResponse,
    ParseResult, ReviewConfigUpdate
)
from app.schemas.common import PageResponse
from app.services.import_service import ImportService
from app.services.review_service import ReviewService

logger = get_logger("app.api.v1.import_batches")
router = APIRouter(prefix="/import-batches", tags=["导入批次"])


def _ensure_quality_counts(batch, db):
    """确保质检计数可用 — 若 batch 的 parsed_pass_count 为 NULL，从 assets 表实时查询补充"""
    if batch.parsed_pass_count is not None:
        return {
            "pass": batch.parsed_pass_count or 0,
            "warning": batch.parsed_warning_count or 0,
            "fail": max((batch.image_count or 0) - (batch.parsed_pass_count or 0) - (batch.parsed_warning_count or 0), 0),
        }
    from app.models.annotation import Asset
    quality_rows = db.query(
        Asset.quality, func.count(Asset.id)
    ).filter(
        Asset.batch_id == str(batch.id),
        Asset.deleted_at.is_(None)
    ).group_by(Asset.quality).all()
    qmap = {row[0]: row[1] for row in quality_rows}
    return {
        "pass": qmap.get("pass", 0),
        "warning": qmap.get("warning", 0),
        "fail": qmap.get("fail", 0),
    }


@router.get("", response_model=PageResponse[BatchListItem])
async def list_batches(
    stockStatus: Optional[str] = Query(None),
    reviewStatus: Optional[str] = Query(None),
    uploaderOrg: Optional[str] = Query(None),
    keyword: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    pageSize: int = Query(20, ge=1),
    db: Session = Depends(get_db)
):
    service = ImportService(db)
    items, total = service.list_batches(
        stock_status=stockStatus,
        review_status=reviewStatus,
        uploader_org=uploaderOrg,
        keyword=keyword,
        page=page,
        page_size=pageSize
    )

    def to_stock_status(status: str) -> str:
        if status == "in_stock":
            return "已入库"
        return "未入库"

    def to_review_status(status: str) -> str:
        mapping = {
            "pending": "未质检",
            "in_progress": "质检中",
            "passed": "已质检",
            "failed": "已质检"
        }
        return mapping.get(status, "未质检")

    def build_item(b):
        qc = _ensure_quality_counts(b, db)
        return BatchListItem(
            id=str(b.id),
            batchNo=b.batch_no,
            batchName=b.batch_name,
            uploaderOrg=b.uploader_org,
            sourceType=b.source_type,
            imageCount=b.image_count or 0,
            objectCount=b.object_count or 0,
            classCount=b.class_count or 0,
            parsedPassCount=qc["pass"],
            parsedWarningCount=qc["warning"],
            parsedFailCount=qc["fail"],
            stockStatus=to_stock_status(b.status),
            reviewStatus=to_review_status(b.review_status),
            reviewRatio=b.review_ratio or 10,
            sampleCount=b.sample_count or 0,
            passedSampleCount=b.passed_sample_count or 0,
            failedSampleCount=b.failed_sample_count or 0,
            status=b.status,
            createdAt=b.created_at
        )

    return {
        "items": [build_item(b) for b in items],
        "page": page,
        "pageSize": pageSize,
        "total": total,
        "hasMore": page * pageSize < total
    }


@router.post("", response_model=BatchResponse)
async def create_batch(request: BatchCreate, db: Session = Depends(get_db)):
    logger.info(f"Creating batch: {request.batchName}")
    service = ImportService(db)
    result = service.create_batch(
        batch_name=request.batchName,
        uploader_org=request.uploaderOrg,
        source_type=request.sourceType
    )
    db.commit()
    return BatchResponse(**result)


@router.get("/{batch_id}", response_model=BatchDetailResponse)
async def get_batch(batch_id: UUID, db: Session = Depends(get_db)):
    service = ImportService(db)
    batch = service.get_batch_detail(batch_id)
    if not batch:
        raise HTTPException(status_code=404, detail="批次不存在")
    qc = _ensure_quality_counts(batch, db)
    return BatchDetailResponse(
        id=str(batch.id),
        batchNo=batch.batch_no,
        batchName=batch.batch_name,
        uploaderOrg=batch.uploader_org,
        sourceType=batch.source_type,
        status=batch.status,
        reviewStatus=batch.review_status,
        reviewRatio=batch.review_ratio or 10,
        sampleCount=batch.sample_count or 0,
        passedSampleCount=batch.passed_sample_count or 0,
        failedSampleCount=batch.failed_sample_count or 0,
        imageCount=batch.image_count or 0,
        objectCount=batch.object_count or 0,
        classCount=batch.class_count or 0,
        parsedPassCount=qc["pass"],
        parsedWarningCount=qc["warning"],
        parsedFailCount=qc["fail"],
        classes=batch.classes or [],
        parseWarnings=batch.parse_warnings or [],
        createdAt=batch.created_at
    )


@router.post("/{batch_id}/files")
async def upload_files(
    batch_id: UUID,
    request: Request,
    db: Session = Depends(get_db)
):
    service = ImportService(db)
    # Get files from request directly
    form = await request.form()
    files = form.getlist("files")
    file_data_list = []
    filename_list = []
    for f in files:
        if hasattr(f, 'read'):
            data = await f.read()
        else:
            data = f
        file_data_list.append(data)
        filename_list.append(f.filename if hasattr(f, 'filename') else str(f))
    result = service.upload_files(batch_id, file_data_list, filename_list)
    db.commit()
    if not result:
        raise HTTPException(status_code=404, detail="批次不存在")
    return result


@router.post("/{batch_id}/zip")
async def upload_zip(
    batch_id: UUID,
    request: Request,
    db: Session = Depends(get_db)
):
    """Upload a ZIP file containing images, labels and description JSONs"""
    service = ImportService(db)
    form = await request.form()
    file = form["file"]
    if not file:
        raise HTTPException(status_code=400, detail="未找到上传文件")
    file_data = await file.read()
    filename = file.filename if hasattr(file, 'filename') else "data.zip"
    result = service.upload_zip(batch_id, file_data, filename)
    db.commit()
    if not result:
        raise HTTPException(status_code=404, detail="批次不存在")
    return result


@router.post("/{batch_id}/parse", response_model=ParseResult)
async def parse_batch(batch_id: UUID, db: Session = Depends(get_db)):
    service = ImportService(db)
    result = service.parse_batch(batch_id)
    db.commit()
    if not result:
        raise HTTPException(status_code=404, detail="批次不存在")
    return result


@router.delete("/{batch_id}")
async def delete_batch(batch_id: UUID, db: Session = Depends(get_db)):
    service = ImportService(db)
    success = service.delete_batch(batch_id)
    db.commit()
    if not success:
        raise HTTPException(status_code=404, detail="批次不存在")
    return {"code": 0, "message": "ok", "data": None}


@router.patch("/{batch_id}/review-config")
async def update_batch_review_config(
    batch_id: UUID,
    request: ReviewConfigUpdate,
    db: Session = Depends(get_db)
):
    service = ReviewService(db)
    result = service.update_review_config(batch_id, request.reviewRatio)
    if not result:
        raise HTTPException(status_code=404, detail="批次不存在")
    return {"code": 0, "message": "ok", "data": result}