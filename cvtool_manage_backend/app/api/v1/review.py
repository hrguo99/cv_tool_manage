from fastapi import APIRouter, Depends, HTTPException, Query, Header
from typing import Optional
from uuid import UUID
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.dependencies import get_current_user, get_user_id_from_token
from app.schemas.review import (
    SampleDecisionRequest, SampleResponse, ReviewSamplesResponse,
    ReviewRecordResponse, StockInRequest, RejectDeleteRequest
)
from app.schemas.common import PageResponse
from app.services.review_service import ReviewService
from app.repositories.batch import BatchRepository

router = APIRouter(prefix="/review-samples", tags=["人工质检"])


@router.get("/batch/{batch_id}/samples", response_model=ReviewSamplesResponse)
async def get_review_samples(
    batch_id: UUID,
    db: Session = Depends(get_db)
):
    batch_repo = BatchRepository(db)
    batch = batch_repo.find_by_id(batch_id)
    review_ratio = batch.review_ratio if batch else 10
    service = ReviewService(db)
    result = service.generate_review_samples(batch_id, review_ratio=review_ratio)
    if not result:
        raise HTTPException(status_code=404, detail="批次不存在")
    return result


@router.get("/samples/{asset_id}")
async def get_sample_detail(
    asset_id: UUID,
    db: Session = Depends(get_db)
):
    from app.repositories.asset import PendingAssetRepository, PendingAnnotationRepository
    import json
    asset_repo = PendingAssetRepository(db)
    ann_repo = PendingAnnotationRepository(db)
    asset = asset_repo.get_by_id(asset_id)
    if not asset:
        raise HTTPException(status_code=404, detail="样本不存在")

    # Get annotations for this asset
    annotations = ann_repo.list_by_asset_id(str(asset.id))

    # Parse annotations into boxes and targetAttributes
    boxes = []
    target_attrs_list = []
    for ann in annotations:
        box = {
            "id": ann.id,
            "label": ann.label,
            "x": ann.x,
            "y": ann.y,
            "w": ann.w,
            "h": ann.h,
            "anchor": json.loads(ann.anchor) if ann.anchor else {},
            "description": ann.description or ""
        }
        boxes.append(box)

        # Parse attributes from JSON string to dict
        attrs = json.loads(ann.attributes) if ann.attributes else {}
        attrs["class_name"] = ann.class_name
        attrs["target_id"] = ann.target_id
        target_attrs_list.append(attrs)

    # Get image attributes from pending asset
    image_attrs = asset.image_attributes or {}
    if isinstance(image_attrs, str):
        try:
            image_attrs = json.loads(image_attrs)
        except:
            image_attrs = {}

    return {
        "asset": {
            "id": str(asset.id),
            "fileName": asset.file_name,
            "width": asset.width,
            "height": asset.height,
            "quality": asset.quality
        },
        "imageUrl": f"/api/v1/pending-assets/{asset.asset_no}/image",
        "boxes": boxes,
        "imageAttributes": image_attrs,
        "targetAttributes": target_attrs_list
    }


@router.post("/samples/{asset_id}/decision")
async def submit_decision(
    asset_id: UUID,
    request: SampleDecisionRequest,
    authorization: str = Header(None),
    db: Session = Depends(get_db)
):
    user_id = get_user_id_from_token(authorization)
    service = ReviewService(db)
    result = service.submit_decision(asset_id, request.decision, user_id, request.note)
    db.commit()
    if not result:
        raise HTTPException(status_code=404, detail="样本不存在")
    return result


@router.post("/batch/{batch_id}/stock-in")
async def stock_in_batch(
    batch_id: UUID,
    request: StockInRequest,
    authorization: str = Header(None),
    db: Session = Depends(get_db)
):
    user_id = get_user_id_from_token(authorization)
    service = ReviewService(db)
    result = service.stock_in_batch(batch_id, user_id)
    db.commit()
    if not result:
        raise HTTPException(status_code=404, detail="批次不存在")
    return result


@router.post("/batch/{batch_id}/reject-delete")
async def reject_delete_batch(
    batch_id: UUID,
    request: RejectDeleteRequest,
    authorization: str = Header(None),
    db: Session = Depends(get_db)
):
    user_id = get_user_id_from_token(authorization)
    service = ReviewService(db)
    result = service.reject_delete_batch(batch_id, request.reason, user_id)
    db.commit()
    if not result:
        raise HTTPException(status_code=404, detail="批次不存在")
    return result


@router.get("/records", response_model=PageResponse[ReviewRecordResponse])
async def list_review_records(
    batchId: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    pageSize: int = Query(20, ge=1, le=500),
    db: Session = Depends(get_db)
):
    service = ReviewService(db)
    items, total = service.list_review_records(
        batch_id=UUID(batchId) if batchId else None,
        page=page,
        page_size=pageSize
    )
    return {
        "items": [ReviewRecordResponse(
            id=str(r.id),
            recordNo=r.record_no,
            batchId=str(r.batch_id),
            batchName=r.batch_name,
            uploaderOrg=r.uploader_org,
            imageCount=r.image_count or 0,
            objectCount=r.object_count or 0,
            sampleCount=r.sample_count or 0,
            reviewedCount=r.reviewed_count or 0,
            passCount=r.pass_count or 0,
            failCount=r.fail_count or 0,
            passRate=r.pass_rate,
            reviewerName=r.reviewer_name,
            reviewerRole=r.reviewer_role,
            status=r.status,
            issueMessages=r.issue_messages or [],
            reviewedAt=r.reviewed_at,
            decision=r.decision
        ) for r in items],
        "page": page,
        "pageSize": pageSize,
        "total": total,
        "hasMore": page * pageSize < total
    }