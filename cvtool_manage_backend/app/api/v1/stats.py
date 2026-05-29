from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from sqlalchemy import func, text, distinct
from app.core.database import get_db
from app.core.database_strategy import get_database_strategy, is_dameng_database
from datetime import datetime, timedelta

router = APIRouter(prefix="/stats", tags=["统计数据"])


@router.get("/overview")
async def get_overview_stats(db: Session = Depends(get_db)):
    from app.models.annotation import Asset, Annotation
    from app.models.import_batch import ImportBatch

    strategy = get_database_strategy()
    is_dm = strategy.is_dameng()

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

    # Unique classes count - use strategy for database-specific SQL
    if is_dm:
        unique_classes = db.query(func.count(Annotation.class_name)).filter(
            Annotation.deleted_at.is_(None),
            Annotation.class_name.isnot(None)
        ).group_by(Annotation.class_name).subquery().count().scalar() or 0
    else:
        unique_classes = db.query(func.count(distinct(Annotation.class_name))).filter(
            Annotation.deleted_at.is_(None),
            Annotation.class_name.isnot(None)
        ).scalar() or 0

    # Unique orgs count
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

    strategy = get_database_strategy()
    is_dm = strategy.is_dameng()

    # 计算日期范围
    end_date = datetime.utcnow()
    start_date = end_date - timedelta(days=days - 1)

    # 生成日期范围内的所有日期
    date_range = []
    current = start_date
    while current <= end_date:
        date_range.append(current.strftime("%Y-%m-%d"))
        current += timedelta(days=1)

    # 根据数据库类型选择查询
    if is_dm:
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


@router.get("/trend-by-unit")
async def get_import_trend_by_unit(
    days: int = Query(30, ge=1, le=90),
    db: Session = Depends(get_db)
):
    """获取最近N天的每日导入图片数量趋势，按单位分组"""
    from app.models.annotation import Asset

    strategy = get_database_strategy()
    is_dm = strategy.is_dameng()

    # 计算日期范围
    end_date = datetime.utcnow()
    start_date = end_date - timedelta(days=days - 1)

    # 生成日期范围内的所有日期
    date_range = []
    current = start_date
    while current <= end_date:
        date_range.append(current.strftime("%Y-%m-%d"))
        current += timedelta(days=1)

    # 先获取所有单位列表（按名称排序保证一致性）
    units_query = text("""
        SELECT DISTINCT uploader_org FROM assets
        WHERE deleted_at IS NULL AND uploader_org IS NOT NULL AND uploader_org != ''
        ORDER BY uploader_org
    """)
    units_result = db.execute(units_query).fetchall()
    units = [row[0] for row in units_result]
    unit_index = {unit: idx for idx, unit in enumerate(units)}

    # 根据数据库类型选择查询（按日期+单位分组）
    if is_dm:
        trend_query = text("""
            SELECT CONVERT(VARCHAR, created_at, 23) as import_date, uploader_org, COUNT(*) as count
            FROM assets
            WHERE deleted_at IS NULL
              AND created_at >= :start_date
              AND created_at < :end_date
              AND uploader_org IS NOT NULL AND uploader_org != ''
            GROUP BY CONVERT(VARCHAR, created_at, 23), uploader_org
            ORDER BY import_date, uploader_org
        """)
    else:
        trend_query = text("""
            SELECT DATE(created_at) as import_date, uploader_org, COUNT(*) as count
            FROM assets
            WHERE deleted_at IS NULL
              AND created_at >= :start_date
              AND created_at < :end_date
              AND uploader_org IS NOT NULL AND uploader_org != ''
            GROUP BY DATE(created_at), uploader_org
            ORDER BY import_date, uploader_org
        """)

    results = db.execute(trend_query, {
        "start_date": start_date,
        "end_date": end_date + timedelta(days=1)
    }).fetchall()

    # 构建数据：date -> {unit: count}
    count_by_date_unit = {}
    for row in results:
        date_str = row[0].strftime("%Y-%m-%d") if not is_dm else row[0]
        unit = row[1]
        count = row[2]
        if date_str not in count_by_date_unit:
            count_by_date_unit[date_str] = {}
        count_by_date_unit[date_str][unit] = count

    # 构建完整的趋势数据
    trend_data = []
    for date_str in date_range:
        date_obj = datetime.strptime(date_str, "%Y-%m-%d")
        row = {
            "key": date_str,
            "date": date_obj.strftime("%m-%d"),
            "total": 0,
        }
        # 添加每个单位的数量
        for unit in units:
            idx = unit_index[unit]
            unit_count = count_by_date_unit.get(date_str, {}).get(unit, 0)
            row[f"unit_{idx}"] = unit_count
            row["total"] += unit_count
        trend_data.append(row)

    return {
        "units": units,
        "data": trend_data
    }


@router.get("/distribution")
async def get_distributions(
    metric: str = Query("environment", description="分布类型: environment, weather, time_of_day"),
    db: Session = Depends(get_db)
):
    """获取环境属性分布 - 使用 asset_attributes 表，只统计有效资产"""
    from app.models.asset_attribute import AssetAttribute
    from app.models.annotation import Asset

    field_mapping = {
        "environment": "environment",
        "weather": "weather",
        "time_of_day": "light_condition",
    }
    field_name = field_mapping.get(metric, "environment")

    if not hasattr(AssetAttribute, field_name):
        return []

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

    strategy = get_database_strategy()
    is_dm = strategy.is_dameng()

    if is_dm:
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


@router.get("/filter-options")
async def get_filter_options(
    batchIds: str = Query("", description="逗号分隔的批次ID，不传则查询所有"),
    db: Session = Depends(get_db)
):
    """获取数据集构建页面的所有可选筛选选项"""
    from app.models.annotation import Asset, Annotation
    import json

    conditions = [Asset.deleted_at.is_(None)]

    if batchIds:
        id_list = [bid.strip() for bid in batchIds.split(",") if bid.strip()]
        if id_list:
            conditions.append(Asset.batch_id.in_(id_list))

    query = db.query(Asset).filter(*conditions).all()

    # 收集所有属性选项
    scenes = set()
    weather = set()
    lights = set()
    payload_types = set()
    uploader_orgs = set()
    qualities = set()

    for asset in query:
        # 获取 image_attributes 中的属性
        attrs = {}
        if asset.image_attributes:
            if isinstance(asset.image_attributes, dict):
                attrs = asset.image_attributes
            else:
                try:
                    attrs = json.loads(asset.image_attributes)
                except:
                    pass

        # scene
        for key in ["scene", "场景", "环境"]:
            if key in attrs and attrs[key]:
                scenes.add(str(attrs[key]))

        # weather
        for key in ["weather", "天气"]:
            if key in attrs and attrs[key]:
                weather.add(str(attrs[key]))

        # light
        for key in ["光照", "light", "time_of_day"]:
            if key in attrs and attrs[key]:
                lights.add(str(attrs[key]))

        # payload_type
        for key in ["载荷类型", "payload_type", "load_type", "sensor_type"]:
            if key in attrs and attrs[key]:
                payload_types.add(str(attrs[key]))

        # uploader_org
        if asset.uploader_org:
            uploader_orgs.add(asset.uploader_org)

        # quality
        if asset.quality:
            qualities.add(asset.quality)

    # 从 annotations 表获取 classes（需要单独查询）
    asset_ids = [asset.id for asset in query]
    classes = set()
    if asset_ids:
        annotations = db.query(Annotation).filter(
            Annotation.deleted_at.is_(None),
            Annotation.asset_id.in_(asset_ids),
            Annotation.class_name.isnot(None)
        ).all()
        for ann in annotations:
            if ann.class_name:
                classes.add(ann.class_name)

    return {
        "scenes": sorted(scenes) if scenes else ["未填写"],
        "weather": sorted(weather) if weather else ["未填写"],
        "lights": sorted(lights) if lights else ["未填写"],
        "payloadTypes": sorted(payload_types) if payload_types else ["未填写"],
        "uploaderOrgs": sorted(uploader_orgs) if uploader_orgs else [],
        "classes": sorted(classes) if classes else [],
        "qualities": sorted(qualities) if qualities else ["pass", "warning", "fail"],
    }