from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from sqlalchemy import func, text
from app.core.database import get_db
from app.core.config import get_settings
from datetime import datetime, timedelta
from typing import Optional

router = APIRouter(prefix="/stats", tags=["统计数据"])


def _is_dm_database():
    """检测是否为达梦数据库"""
    try:
        settings = get_settings()
        db_url = settings.database_url.lower()
        return "dm" in db_url or "dameng" in db_url or "dmmbs" in db_url
    except:
        return False


@router.get("/overview")
async def get_overview_stats(db: Session = Depends(get_db)):
    from app.models.annotation import Asset, Annotation
    from app.models.import_batch import ImportBatch

    is_dm = _is_dm_database()

    # Total assets count
    total_assets = db.query(func.count(Asset.id)).filter(Asset.deleted_at.is_(None)).scalar() or 0

    # Total annotations count
    total_objects = db.query(func.count(Annotation.id)).filter(Annotation.deleted_at.is_(None)).scalar() or 0

    # Quality counts
    quality_pass = db.query(func.count(Asset.id)).filter(
        Asset.deleted_at.is_(None),
        Asset.quality == "pass"
    ).scalar() or 0
    quality_fail = db.query(func.count(Asset.id)).filter(
        Asset.deleted_at.is_(None),
        Asset.quality == "fail"
    ).scalar() or 0
    quality_warning = db.query(func.count(Asset.id)).filter(
        Asset.deleted_at.is_(None),
        Asset.quality == "warning"
    ).scalar() or 0

    # Batch counts
    total_batches = db.query(func.count(ImportBatch.id)).filter(ImportBatch.deleted_at.is_(None)).scalar() or 0
    pending_batches = db.query(func.count(ImportBatch.id)).filter(
        ImportBatch.deleted_at.is_(None),
        ImportBatch.status.in_(["wait_upload", "uploading", "uploaded", "parsing", "pending_review", "in_review"])
    ).scalar() or 0
    in_stock_batches = db.query(func.count(ImportBatch.id)).filter(
        ImportBatch.deleted_at.is_(None),
        ImportBatch.status == "in_stock"
    ).scalar() or 0

    # Calculate pass rate
    pass_rate = round((quality_pass / total_assets * 100), 1) if total_assets > 0 else 0

    # Unique classes count - 达梦不支持嵌套聚合函数，需要拆开写
    if is_dm:
        # 达梦方式：先 distinct 再 count
        unique_classes = db.query(func.count(Annotation.class_name)).filter(
            Annotation.deleted_at.is_(None),
            Annotation.class_name.isnot(None)
        ).group_by(Annotation.class_name).subquery().count().scalar() or 0
    else:
        unique_classes = db.query(func.count(func.distinct(Annotation.class_name))).filter(
            Annotation.deleted_at.is_(None),
            Annotation.class_name.isnot(None)
        ).scalar() or 0

    # Unique orgs count
    from sqlalchemy import distinct
    if is_dm:
        unique_orgs = db.query(func.count(Asset.uploader_org)).filter(
            Asset.deleted_at.is_(None),
            Asset.uploader_org.isnot(None)
        ).group_by(Asset.uploader_org).subquery().count().scalar() or 0
    else:
        unique_orgs = db.query(func.count(distinct(Asset.uploader_org))).filter(
            Asset.deleted_at.is_(None),
            Asset.uploader_org.isnot(None)
        ).scalar() or 0

    # Class distribution (count by class_name)
    class_distribution = db.query(
        Annotation.class_name,
        func.count(Annotation.id)
    ).filter(
        Annotation.deleted_at.is_(None),
        Annotation.class_name.isnot(None)
    ).group_by(Annotation.class_name).all()

    # Org distribution (count by uploader_org)
    org_distribution = db.query(
        Asset.uploader_org,
        func.count(Asset.id)
    ).filter(
        Asset.deleted_at.is_(None),
        Asset.uploader_org.isnot(None)
    ).group_by(Asset.uploader_org).all()

    # Environment distribution (from asset_attributes table - using ORM for DM compatibility)
    from app.models.asset_attribute import AssetAttribute
    env_distribution = db.query(
        AssetAttribute.environment,
        func.count(AssetAttribute.id)
    ).filter(
        AssetAttribute.deleted_at.is_(None)
    ).group_by(AssetAttribute.environment).all()

    # Map sceneDistribution to environment for backward compatibility
    scene_distribution = [(row[0], row[1]) for row in env_distribution]

    # Class stats with id, name, object_count
    class_stats = [
        {"id": idx, "name": row[0], "object_count": row[1]}
        for idx, row in enumerate(class_distribution)
    ]

    return {
        "totalImages": total_assets,
        "totalObjects": total_objects,
        "qualityCounts": {
            "pass": quality_pass,
            "fail": quality_fail,
            "warning": quality_warning
        },
        "passRate": pass_rate,
        "classStats": class_stats,
        "classDistribution": [{"name": row[0], "value": row[1]} for row in class_distribution],
        "orgDistribution": [{"name": row[0], "value": row[1]} for row in org_distribution],
        "sceneDistribution": [{"name": row[0], "value": row[1]} for row in scene_distribution],
        "batchCount": in_stock_batches,
        "pendingBatchCount": pending_batches,
        "inStockBatchCount": in_stock_batches,
        "uniqueClasses": unique_classes,
        "uniqueOrgs": unique_orgs,
    }


@router.get("/trend")
async def get_import_trend(
    days: int = Query(30, ge=1, le=90),
    db: Session = Depends(get_db)
):
    """获取最近N天的每日导入图片数量趋势"""
    from app.models.annotation import Asset

    is_dm = _is_dm_database()

    # 计算日期范围
    end_date = datetime.utcnow()
    start_date = end_date - timedelta(days=days - 1)

    # 生成日期范围内的所有日期
    date_range = []
    current = start_date
    while current <= end_date:
        date_range.append(current.strftime("%Y-%m-%d"))
        current += timedelta(days=1)

    # 查询每天的导入数量
    if is_dm:
        # 达梦数据库：使用 CONVERT 函数或类似方式处理日期
        trend_query = text("""
            SELECT CONVERT(VARCHAR, created_at, 23) as import_date, COUNT(*) as count
            FROM assets
            WHERE deleted_at IS NULL
              AND created_at >= :start_date
              AND created_at < :end_date
            GROUP BY CONVERT(VARCHAR, created_at, 23)
            ORDER BY import_date
        """)
    else:
        # PostgreSQL
        trend_query = text("""
            SELECT DATE(created_at) as import_date, COUNT(*) as count
            FROM assets
            WHERE deleted_at IS NULL
              AND created_at >= :start_date
              AND created_at < :end_date
            GROUP BY DATE(created_at)
            ORDER BY import_date
        """)
    results = db.execute(trend_query, {
        "start_date": start_date,
        "end_date": end_date + timedelta(days=1)
    }).fetchall()

    # 构建日期到数量的映射
    count_by_date = {}
    for row in results:
        if is_dm:
            # 达梦返回的是字符串
            count_by_date[row[0]] = row[1]
        else:
            count_by_date[row[0].strftime("%Y-%m-%d")] = row[1]

    # 构建完整的趋势数据，填充没有导入的日期
    trend_data = []
    for date_str in date_range:
        date_obj = datetime.strptime(date_str, "%Y-%m-%d")
        trend_data.append({
            "key": date_str,
            "date": date_obj.strftime("%m-%d"),
            "total": count_by_date.get(date_str, 0)
        })

    return trend_data


@router.get("/distribution")
async def get_distributions(
    metric: str = Query("environment", description="分布类型: environment, weather, time_of_day"),
    db: Session = Depends(get_db)
):
    """获取环境属性分布 - 使用 asset_attributes 表，只统计有效资产"""
    from app.models.asset_attribute import AssetAttribute
    from app.models.annotation import Asset
    from sqlalchemy import func

    # Map metric to field name
    field_mapping = {
        "environment": "environment",
        "weather": "weather",
        "time_of_day": "light_condition",
    }
    field_name = field_mapping.get(metric, "environment")

    if not hasattr(AssetAttribute, field_name):
        return []

    # Join with assets table to only count attributes for active (non-deleted) assets
    field_col = getattr(AssetAttribute, field_name)
    results = db.query(
        field_col,
        func.count(AssetAttribute.id)
    ).join(
        Asset, Asset.id == AssetAttribute.asset_id
    ).filter(
        AssetAttribute.deleted_at.is_(None),
        Asset.deleted_at.is_(None)
    ).group_by(
        field_col
    ).order_by(
        func.count(AssetAttribute.id).desc()
    ).limit(20).all()

    return [{"name": row[0] or "未填写", "value": row[1]} for row in results]


@router.get("/class-image-distribution")
async def get_class_image_distribution(db: Session = Depends(get_db)):
    """获取每个类别关联的图片数量（去重）"""
    from app.models.annotation import Asset, Annotation

    is_dm = _is_dm_database()

    if is_dm:
        # 达梦数据库：使用子查询实现去重计数
        query = text("""
            SELECT a.class_name, COUNT(*) as image_count
            FROM (
                SELECT DISTINCT class_name, asset_id
                FROM annotations
                WHERE deleted_at IS NULL
                  AND class_name IS NOT NULL
            ) a
            GROUP BY a.class_name
            ORDER BY image_count DESC
        """)
    else:
        # PostgreSQL
        query = text("""
            SELECT a.class_name, COUNT(DISTINCT a.asset_id) as image_count
            FROM annotations a
            WHERE a.deleted_at IS NULL
              AND a.class_name IS NOT NULL
            GROUP BY a.class_name
            ORDER BY image_count DESC
        """)
    results = db.execute(query).fetchall()

    return [{"name": row[0], "value": row[1]} for row in results]