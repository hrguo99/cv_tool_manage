from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from typing import Optional, List
from uuid import UUID
import json
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.repositories.asset import PendingAssetRepository, PendingAnnotationRepository
from app.services.file_service import FileService

router = APIRouter(prefix="/pending-assets", tags=["待质检资产"])


@router.get("/batch/{batch_id}")
async def list_pending_assets_by_batch(
    batch_id: UUID,
    db: Session = Depends(get_db)
):
    """Get all pending assets for a batch"""
    asset_repo = PendingAssetRepository(db)
    ann_repo = PendingAnnotationRepository(db)

    assets = asset_repo.list_by_batch(batch_id)
    result = []
    for asset in assets:
        annotations = ann_repo.list_by_asset_id(str(asset.id))
        boxes = []
        for ann in annotations:
            attrs = json.loads(ann.attributes) if ann.attributes and ann.attributes != "{}" else {}
            anchor = {}
            if ann.anchor:
                try:
                    anchor = json.loads(ann.anchor) if isinstance(ann.anchor, str) else ann.anchor
                except:
                    pass
            # If anchor is empty but attributes has coordinates, use those
            if not anchor and attrs:
                anchor = {
                    "x1": float(attrs.get("水平框xmin") or attrs.get("x1") or 0),
                    "y1": float(attrs.get("水平框ymin") or attrs.get("y1") or 0),
                    "x2": float(attrs.get("水平框xmax") or attrs.get("x2") or 0),
                    "y2": float(attrs.get("水平框ymax") or attrs.get("y2") or 0)
                }
            boxes.append({
                "id": str(ann.id),
                "label": ann.class_name or ann.label or "",
                "x": float(ann.x) if ann.x else 0,
                "y": float(ann.y) if ann.y else 0,
                "w": float(ann.w) if ann.w else 0,
                "h": float(ann.h) if ann.h else 0,
                "anchor": anchor,
                "attributes": attrs,
                "description": ann.description or ""
            })

        image_attrs = asset.image_attributes or {}
        if isinstance(image_attrs, str):
            try:
                image_attrs = json.loads(image_attrs)
            except:
                image_attrs = {}

        result.append({
            "id": str(asset.id),
            "assetNo": asset.asset_no,
            "fileName": asset.file_name,
            "batchId": str(asset.batch_id),
            "imageUrl": f"/api/v1/pending-assets/{asset.asset_no}/image",
            "thumbnailUrl": f"/api/v1/pending-assets/{asset.asset_no}/image",
            "width": asset.width or 0,
            "height": asset.height or 0,
            "boxes": boxes,
            "attrs": image_attrs,
            "quality": asset.quality or "pass",
            "sampled": asset.is_sampled or False,
            "sampleDecision": asset.sample_decision or "pending"
        })

    return {"items": result, "total": len(result)}


@router.get("/{asset_no}/image")
async def get_pending_asset_image(asset_no: str, db: Session = Depends(get_db)):
    """Get image for a pending asset by asset_no"""
    repo = PendingAssetRepository(db)
    asset = repo.find_by_asset_no(asset_no)
    if not asset or not asset.image_key:
        raise HTTPException(status_code=404, detail="图片不存在")

    # Stream image from MinIO
    file_service = FileService()
    try:
        image_data = file_service.download_image(asset.image_key)
    except Exception:
        raise HTTPException(status_code=404, detail="图片不存在")

    return StreamingResponse(
        content=iter([image_data]),
        media_type="image/jpeg",
        headers={"Content-Disposition": f"inline; filename={asset.file_name}"}
    )