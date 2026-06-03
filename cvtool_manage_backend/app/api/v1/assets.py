from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from typing import Optional
from uuid import UUID
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.logging_config import get_logger
from app.schemas.asset import AssetResponse, AssetListItem, AssetUpdate
from app.schemas.common import PageResponse
from app.repositories.asset import AssetRepository, AnnotationRepository
from app.repositories.batch import BatchRepository
from app.services.file_service import FileService
import json

logger = get_logger("app.api.v1.assets")
router = APIRouter(prefix="/assets", tags=["数据资产"])


@router.get("/count")
async def count_assets(
    keyword: Optional[str] = Query(None),
    unitName: Optional[str] = Query(None),
    batchName: Optional[str] = Query(None),
    batchId: Optional[str] = Query(None),
    quality: Optional[str] = Query(None),
    db: Session = Depends(get_db)
):
    repo = AssetRepository(db)
    _, total = repo.list_assets(
        keyword=keyword,
        unit_name=unitName,
        batch_name=batchName,
        batch_id=batchId,
        quality=quality,
        page=1,
        page_size=1
    )
    return {"total": total}


@router.get("", response_model=PageResponse[AssetListItem])
async def list_assets(
    keyword: Optional[str] = Query(None),
    unitName: Optional[str] = Query(None),
    batchName: Optional[str] = Query(None),
    className: Optional[str] = Query(None),
    scene: Optional[str] = Query(None),
    light: Optional[str] = Query(None),
    weather: Optional[str] = Query(None),
    quality: Optional[str] = Query(None),
    attrKey: Optional[str] = Query(None),
    attrValue: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    pageSize: int = Query(20, ge=1),
    db: Session = Depends(get_db)
):
    repo = AssetRepository(db)
    ann_repo = AnnotationRepository(db)
    batch_repo = BatchRepository(db)
    items, total = repo.list_assets(
        keyword=keyword,
        unit_name=unitName,
        batch_name=batchName,
        class_name=className,
        scene=scene,
        light=light,
        weather=weather,
        quality=quality,
        attr_key=attrKey,
        attr_value=attrValue,
        page=page,
        page_size=pageSize
    )
    db.commit()

    # Batch-fetch batch names (1 query instead of N)
    batch_ids = list(set(str(a.batch_id) for a in items if a.batch_id))
    batch_map = batch_repo.find_by_ids(batch_ids) if batch_ids else {}
    batch_map = {bid: b.batch_name for bid, b in batch_map.items()}

    # Batch-fetch annotations (1 query instead of N)
    asset_ids = [str(a.id) for a in items]
    all_annotations = ann_repo.list_by_asset_ids(asset_ids)
    # Group annotations by asset_id
    ann_by_asset = {}
    for ann in all_annotations:
        ann_by_asset.setdefault(str(ann.asset_id), []).append(ann)

    parsed_items = []
    for a in items:
        # Handle both JSONB (already dict) and TEXT (JSON string)
        raw_attrs = a.image_attributes
        if raw_attrs is None:
            attrs = {}
        elif isinstance(raw_attrs, dict):
            attrs = raw_attrs
        elif isinstance(raw_attrs, str) and raw_attrs.strip():
            try:
                attrs = json.loads(raw_attrs)
                if not isinstance(attrs, dict):
                    attrs = {}
            except:
                attrs = {}
        else:
            attrs = {}

        # Use pre-fetched annotations for this asset
        annotations = ann_by_asset.get(str(a.id), [])
        boxes = []
        class_names_set = set()
        for ann in annotations:
            class_names_set.add(ann.class_name or ann.label or "")
            # Parse anchor
            anchor = {}
            if ann.anchor:
                try:
                    anchor = json.loads(ann.anchor) if isinstance(ann.anchor, str) else ann.anchor
                except:
                    pass
            # If anchor is empty but attributes has coordinates, use those
            ann_attrs = ann.attributes or {}
            if isinstance(ann_attrs, str):
                try:
                    ann_attrs = json.loads(ann_attrs)
                except:
                    ann_attrs = {}
            if not anchor and ann_attrs:
                anchor = {
                    "x1": float(ann_attrs.get("水平框xmin") or ann_attrs.get("x1") or 0),
                    "y1": float(ann_attrs.get("水平框ymin") or ann_attrs.get("y1") or 0),
                    "x2": float(ann_attrs.get("水平框xmax") or ann_attrs.get("x2") or 0),
                    "y2": float(ann_attrs.get("水平框ymax") or ann_attrs.get("y2") or 0),
                }
            boxes.append({
                "id": str(ann.id),
                "label": ann.class_name or ann.label or "",
                "classId": ann.class_id,
                "x": float(ann.x) if ann.x else 0,
                "y": float(ann.y) if ann.y else 0,
                "w": float(ann.w) if ann.w else 0,
                "h": float(ann.h) if ann.h else 0,
                "anchor": anchor,
                "attributes": ann_attrs if isinstance(ann_attrs, dict) else {},
                "description": ann.description or ""
            })

        parsed_items.append(AssetListItem(
            id=str(a.id),
            asset_no=a.asset_no,
            fileName=a.file_name,
            thumbnailUrl=f"/api/v1/assets/{a.asset_no}/image",
            imageUrl=f"/api/v1/assets/{a.asset_no}/image",
            batchId=str(a.batch_id) if a.batch_id else None,
            batchName=batch_map.get(str(a.batch_id), str(a.batch_id)) if a.batch_id else None,
            uploaderOrg=a.uploader_org,
            classNames=list(class_names_set),
            objectCount=len(boxes),
            quality=a.quality or "pass",
            attrs=attrs if isinstance(attrs, dict) else {},
            boxes=boxes,
            yoloObjectCount=len(boxes)
        ))
    return {
        "items": parsed_items,
        "page": page,
        "pageSize": pageSize,
        "total": total,
        "hasMore": page * pageSize < total
    }


@router.get("/{asset_id}", response_model=AssetResponse)
async def get_asset(asset_id: UUID, db: Session = Depends(get_db)):
    logger.debug(f"Fetching asset: {asset_id}")
    repo = AssetRepository(db)
    ann_repo = AnnotationRepository(db)
    asset = repo.find_by_id(asset_id)
    if not asset:
        logger.warning(f"Asset not found: {asset_id}")
        raise HTTPException(status_code=404, detail="资产不存在")

    # Get annotations for this asset
    annotations = ann_repo.list_by_asset_id(str(asset.id))
    boxes = []
    class_names_set = set()
    target_attrs_list = []
    for ann in annotations:
        class_names_set.add(ann.class_name or ann.label or "")
        # Parse anchor
        anchor = {}
        if ann.anchor:
            try:
                anchor = json.loads(ann.anchor) if isinstance(ann.anchor, str) else ann.anchor
            except:
                pass
        # If anchor is empty but attributes has coordinates, use those
        ann_attrs = ann.attributes or {}
        if isinstance(ann_attrs, str):
            try:
                ann_attrs = json.loads(ann_attrs)
            except:
                ann_attrs = {}
        if not anchor and ann_attrs:
            anchor = {
                "x1": float(ann_attrs.get("水平框xmin") or ann_attrs.get("x1") or 0),
                "y1": float(ann_attrs.get("水平框ymin") or ann_attrs.get("y1") or 0),
                "x2": float(ann_attrs.get("水平框xmax") or ann_attrs.get("x2") or 0),
                "y2": float(ann_attrs.get("水平框ymax") or ann_attrs.get("y2") or 0),
            }
        boxes.append({
            "id": str(ann.id),
            "label": ann.class_name or ann.label or "",
            "classId": ann.class_id,
            "x": float(ann.x) if ann.x else 0,
            "y": float(ann.y) if ann.y else 0,
            "w": float(ann.w) if ann.w else 0,
            "h": float(ann.h) if ann.h else 0,
            "anchor": anchor,
            "attributes": ann_attrs if isinstance(ann_attrs, dict) else {},
            "description": ann.description or ""
        })
        target_attrs_list.append({
            "label": ann.class_name or ann.label or "",
            "attributes": ann_attrs if isinstance(ann_attrs, dict) else {},
            "anchor": anchor
        })

    return AssetResponse(
        id=str(asset.id),
        fileName=asset.file_name,
        thumbnailUrl=f"/api/v1/assets/{asset.asset_no}/image",
        batchName=str(asset.batch_id) if asset.batch_id else None,
        uploaderOrg=asset.uploader_org,
        classNames=list(class_names_set),
        objectCount=len(boxes),
        quality=asset.quality,
        attrs=asset.image_attributes or {},
        width=asset.width,
        height=asset.height,
        boxes=boxes,
        imageAttributes=asset.image_attributes or {},
        targetAttributes=target_attrs_list
    )


@router.get("/{asset_no}/image")
async def get_asset_image(asset_no: str, db: Session = Depends(get_db)):
    repo = AssetRepository(db)
    asset = repo.find_by_asset_no(asset_no)
    if not asset or not asset.image_key:
        raise HTTPException(status_code=404, detail="图片不存在")
    try:
        file_service = FileService()
        image_data = file_service.download_image(asset.image_key)
        return StreamingResponse(
            content=iter([image_data]),
            media_type="image/jpeg",
            headers={"Content-Disposition": f"inline; filename={asset.file_name}"}
        )
    except Exception as e:
        # Fallback to fake data if MinIO is not available
        return StreamingResponse(
            content=iter([b"fake_image_data"]),
            media_type="image/jpeg",
            headers={"Content-Disposition": f"inline; filename={asset.file_name}"}
        )


@router.patch("/{asset_id}")
async def update_asset(
    asset_id: UUID,
    request: AssetUpdate,
    db: Session = Depends(get_db)
):
    repo = AssetRepository(db)
    data = request.model_dump(exclude_unset=True)
    asset = repo.update_asset(asset_id, data)
    db.commit()
    if not asset:
        raise HTTPException(status_code=404, detail="资产不存在")
    return {"code": 0, "message": "ok", "data": {"id": str(asset.id)}}


@router.delete("/{asset_id}")
async def delete_asset(asset_id: UUID, db: Session = Depends(get_db)):
    repo = AssetRepository(db)
    success = repo.delete_asset(asset_id)
    db.commit()
    if not success:
        raise HTTPException(status_code=404, detail="资产不存在")
    return {"code": 0, "message": "ok", "data": None}