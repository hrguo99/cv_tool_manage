from fastapi import APIRouter, Depends, Query
from typing import Optional
from sqlalchemy.orm import Session
from sqlalchemy import func, distinct
from app.core.database import get_db

router = APIRouter(prefix="/dashboard", tags=["总览统计"])


@router.get("/overview")
async def get_overview(
    from_date: Optional[str] = Query(None),
    to_date: Optional[str] = Query(None),
    db: Session = Depends(get_db)
):
    from app.models.annotation import Asset, Annotation
    from app.models.import_batch import ImportBatch
    from app.models.dataset_version import DatasetVersion
    from app.models.export_task import ExportTask
    from app.models.asset_attribute import AssetAttribute

    # KPI counts - only stocked assets (已入库的数据)
    total_images = db.query(func.count(Asset.id)).filter(Asset.deleted_at.is_(None)).scalar() or 0

    # Total boxes - only annotations from stocked assets
    total_boxes = db.query(func.count(Annotation.id)).filter(
        Annotation.deleted_at.is_(None),
        Annotation.asset_id.in_(
            db.query(Asset.id).filter(Asset.deleted_at.is_(None))
        )
    ).scalar() or 0

    import_batch_count = db.query(func.count(ImportBatch.id)).filter(
        ImportBatch.deleted_at.is_(None),
        ImportBatch.status == "in_stock"
    ).scalar() or 0

    # Pending review = status not in_stock (待质检的批次)
    pending_review_batch_count = db.query(func.count(ImportBatch.id)).filter(
        ImportBatch.deleted_at.is_(None),
        ImportBatch.status != "in_stock"
    ).scalar() or 0

    dataset_version_count = db.query(func.count(DatasetVersion.id)).filter(
        DatasetVersion.deleted_at.is_(None)
    ).scalar() or 0

    export_task_count = db.query(func.count(ExportTask.id)).filter(
        ExportTask.deleted_at.is_(None)
    ).scalar() or 0

    # Quality pass rate - only from stocked assets
    quality_pass = db.query(func.count(Asset.id)).filter(
        Asset.deleted_at.is_(None),
        Asset.quality == "pass"
    ).scalar() or 0
    quality_pass_rate = round((quality_pass / total_images * 100), 1) if total_images > 0 else 0.0

    # Category distribution - only from stocked assets' annotations
    class_dist = db.query(
        Annotation.class_name,
        func.count(Annotation.id).label('count')
    ).filter(
        Annotation.deleted_at.is_(None),
        Annotation.asset_id.in_(
            db.query(Asset.id).filter(Asset.deleted_at.is_(None))
        )
    ).group_by(Annotation.class_name).all()

    category_distribution = [
        {"name": row.class_name, "value": row.count}
        for row in class_dist
    ]

    # Upload unit distribution
    org_dist = db.query(
        Asset.uploader_org,
        func.count(Asset.id).label('count')
    ).filter(
        Asset.deleted_at.is_(None),
        Asset.uploader_org.isnot(None)
    ).group_by(Asset.uploader_org).all()

    upload_unit_distribution = [
        {"name": row.uploader_org or "未知单位", "value": row.count}
        for row in org_dist
    ]

    # Environment distribution (from asset_attributes table)
    env_dist = db.query(
        AssetAttribute.environment,
        func.count(AssetAttribute.id)
    ).filter(
        AssetAttribute.deleted_at.is_(None)
    ).group_by(AssetAttribute.environment).all()

    environment_distribution = [
        {"name": row[0] or "未填写", "value": row[1]}
        for row in env_dist
    ]

    # Latest import batches - only stocked batches (已入库)
    latest_batches = db.query(ImportBatch).filter(
        ImportBatch.deleted_at.is_(None),
        ImportBatch.status == "in_stock"
    ).order_by(ImportBatch.created_at.desc()).limit(5).all()

    latest_import_batches = [
        {
            "id": str(b.id),
            "batchName": b.batch_name,
            "status": b.status,
            "imageCount": b.image_count or 0,
            "createdAt": b.created_at.isoformat() if b.created_at else None
        }
        for b in latest_batches
    ]

    return {
        "kpis": {
            "totalImages": total_images,
            "totalBoxes": total_boxes,
            "importBatchCount": import_batch_count,
            "pendingReviewBatchCount": pending_review_batch_count,
            "datasetVersionCount": dataset_version_count,
            "exportTaskCount": export_task_count,
            "qualityPassRate": quality_pass_rate
        },
        "categoryDistribution": category_distribution,
        "uploadUnitDistribution": upload_unit_distribution,
        "environmentDistribution": environment_distribution,
        "importTrend": [],
        "latestImportBatches": latest_import_batches,
        "recentActivities": []
    }