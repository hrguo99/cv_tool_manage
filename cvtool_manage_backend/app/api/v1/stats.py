from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from sqlalchemy import func, text, distinct, and_
from app.core.database import get_db
from app.core.database_strategy import get_database_strategy, is_dameng_database
from app.core.cache import stats_cache
from datetime import datetime, timedelta

router = APIRouter(prefix="/stats", tags=["统计数据"])

# 统计缓存 TTL (秒)
STATS_TTL = 30


@router.get("/overview")
async def get_overview_stats(db: Session = Depends(get_db)):
    cached = stats_cache.get("overview", STATS_TTL)
    if cached is not None:
        return cached

    from app.models.annotation import Asset, Annotation
    from app.models.import_batch import ImportBatch
    from app.models.asset_attribute import AssetAttribute

    strategy = get_database_strategy()
    is_dm = strategy.is_dameng()

    # === 查询 1: assets 聚合 (total + quality 分组) — 1 条 SQL ===
    asset_stats = db.query(
        func.count(Asset.id),
        func.count(distinct(Asset.uploader_org)),
    ).filter(Asset.deleted_at.is_(None)).first()
    total_assets = asset_stats[0] or 0
    unique_orgs = asset_stats[1] or 0

    # Quality 分组 — 1 条 SQL
    quality_rows = db.query(
        Asset.quality,
        func.count(Asset.id)
    ).filter(
        Asset.deleted_at.is_(None)
    ).group_by(Asset.quality).all()
    quality_map = {row[0]: row[1] for row in quality_rows}
    quality_pass = quality_map.get("pass", 0)
    quality_fail = quality_map.get("fail", 0)
    quality_warning = quality_map.get("warning", 0)
    pass_rate = round((quality_pass / total_assets * 100), 1) if total_assets > 0 else 0

    # === 查询 2: annotations 聚合 (total + class 分组) — 1 条 SQL ===
    total_objects = db.query(func.count(Annotation.id)).filter(
        Annotation.deleted_at.is_(None)
    ).scalar() or 0

    unique_classes = db.query(func.count(distinct(Annotation.class_name))).filter(
        Annotation.deleted_at.is_(None),
        Annotation.class_name.isnot(None)
    ).scalar() or 0

    class_distribution = db.query(
        Annotation.class_name,
        func.count(Annotation.id)
    ).filter(
        Annotation.deleted_at.is_(None),
        Annotation.class_name.isnot(None)
    ).group_by(Annotation.class_name).all()

    # === 查询 3: batches 聚合 — 1 条 SQL ===
    batch_rows = db.query(
        ImportBatch.status,
        func.count(ImportBatch.id)
    ).filter(
        ImportBatch.deleted_at.is_(None)
    ).group_by(ImportBatch.status).all()
    batch_map = {row[0]: row[1] for row in batch_rows}
    pending_statuses = {"wait_upload", "uploading", "uploaded", "parsing", "pending_review", "in_review"}
    in_stock_batches = batch_map.get("in_stock", 0)
    pending_batches = sum(v for k, v in batch_map.items() if k in pending_statuses)

    # === 查询 4: org 分布 — 1 条 SQL ===
    org_distribution = db.query(
        Asset.uploader_org,
        func.count(Asset.id)
    ).filter(
        Asset.deleted_at.is_(None),
        Asset.uploader_org.isnot(None)
    ).group_by(Asset.uploader_org).all()

    # === 查询 5: environment 分布 — 1 条 SQL ===
    env_distribution = db.query(
        AssetAttribute.environment,
        func.count(AssetAttribute.id)
    ).filter(
        AssetAttribute.deleted_at.is_(None)
    ).group_by(AssetAttribute.environment).all()

    scene_distribution = [(row[0], row[1]) for row in env_distribution]

    class_stats = [
        {"id": idx, "name": row[0], "object_count": row[1]}
        for idx, row in enumerate(class_distribution)
    ]

    result = {
        "totalImages": total_assets,
        "totalObjects": total_objects,
        "qualityCounts": {
            "pass": quality_pass,
            "fail": quality_fail,
            "warning": quality_warning
        },
        "passRate": pass_rate,
        "exportableCount": max(total_assets - quality_fail, 0),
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
    stats_cache.set("overview", result)
    return result


@router.get("/trend")
async def get_import_trend(
    days: int = Query(30, ge=1, le=90),
    db: Session = Depends(get_db)
):
    """获取最近N天的每日导入图片数量趋势"""
    cache_key = f"trend:{days}"
    cached = stats_cache.get(cache_key, STATS_TTL)
    if cached is not None:
        return cached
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

    stats_cache.set(cache_key, trend_data)
    return trend_data


@router.get("/trend-by-unit")
async def get_import_trend_by_unit(
    days: int = Query(30, ge=1, le=90),
    db: Session = Depends(get_db)
):
    """获取最近N天的每日导入图片数量趋势，按单位分组"""
    cache_key = f"trend_by_unit:{days}"
    cached = stats_cache.get(cache_key, STATS_TTL)
    if cached is not None:
        return cached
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

    result = {
        "units": units,
        "data": trend_data
    }
    stats_cache.set(cache_key, result)
    return result


@router.get("/distribution")
async def get_distributions(
    metric: str = Query("environment", description="分布类型: environment, weather, time_of_day"),
    db: Session = Depends(get_db)
):
    """获取环境属性分布 - 使用 asset_attributes 表，只统计有效资产"""
    cache_key = f"distribution:{metric}"
    cached = stats_cache.get(cache_key, STATS_TTL)
    if cached is not None:
        return cached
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

    result = [{"name": row[0] or "未填写", "value": row[1]} for row in results]
    stats_cache.set(cache_key, result)
    return result


@router.get("/class-image-distribution")
async def get_class_image_distribution(db: Session = Depends(get_db)):
    """获取每个类别关联的图片数量（去重）"""
    cached = stats_cache.get("class_image_dist", STATS_TTL)
    if cached is not None:
        return cached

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

    result = [{"name": row[0], "value": row[1]} for row in results]
    stats_cache.set("class_image_dist", result)
    return result


@router.get("/filter-options")
async def get_filter_options(
    batchIds: str = Query("", description="逗号分隔的批次ID，不传则查询所有"),
    db: Session = Depends(get_db)
):
    """获取数据集构建页面的所有可选筛选选项 — 使用 SQL 聚合，避免全量加载"""
    cache_key = f"filter_options:{batchIds}"
    cached = stats_cache.get(cache_key, STATS_TTL)
    if cached is not None:
        return cached
    from app.models.annotation import Asset, Annotation
    from app.models.asset_attribute import AssetAttribute

    conditions = [Asset.deleted_at.is_(None)]
    if batchIds:
        id_list = [bid.strip() for bid in batchIds.split(",") if bid.strip()]
        if id_list:
            conditions.append(Asset.batch_id.in_(id_list))

    asset_filter = and_(*conditions)

    # 1. 场景/天气/光照 — 从 asset_attributes 一次查询全取
    attr_join_filter = and_(
        AssetAttribute.deleted_at.is_(None),
        asset_filter
    )

    attr_rows = db.query(
        AssetAttribute.scene,
        AssetAttribute.weather,
        AssetAttribute.light_condition,
    ).join(
        Asset, Asset.id == AssetAttribute.asset_id
    ).filter(
        attr_join_filter
    ).distinct().all()

    scenes = sorted(set(r[0] for r in attr_rows if r[0])) or ["未填写"]
    weather = sorted(set(r[1] for r in attr_rows if r[1])) or ["未填写"]
    lights = sorted(set(r[2] for r in attr_rows if r[2])) or ["未填写"]

    # 2. 载荷类型 — 从 asset_attributes.extra_attributes 提取
    #    只取 extra_attributes 列，避免加载整行
    payload_rows = db.query(
        AssetAttribute.extra_attributes
    ).join(
        Asset, Asset.id == AssetAttribute.asset_id
    ).filter(
        attr_join_filter,
        AssetAttribute.extra_attributes.isnot(None)
    ).all()
    payload_types = set()
    import json
    for row in payload_rows:
        attrs = row[0]
        if isinstance(attrs, str):
            try:
                attrs = json.loads(attrs)
            except:
                attrs = {}
        if isinstance(attrs, dict):
            for key in ["载荷类型", "payload_type", "load_type", "sensor_type"]:
                if key in attrs and attrs[key]:
                    payload_types.add(str(attrs[key]))
    payload_types = sorted(payload_types) if payload_types else ["未填写"]

    # 3. 类别 + 单位 + 质量 — 一次子查询复用
    asset_id_subquery = db.query(Asset.id).filter(asset_filter).subquery()
    classes = sorted([row[0] for row in db.query(
        distinct(Annotation.class_name)
    ).filter(
        Annotation.deleted_at.is_(None),
        Annotation.asset_id.in_(asset_id_subquery),
        Annotation.class_name.isnot(None)
    ).all()]) or []

    uploader_orgs = sorted([row[0] for row in db.query(
        distinct(Asset.uploader_org)
    ).filter(
        asset_filter,
        Asset.uploader_org.isnot(None),
        Asset.uploader_org != ''
    ).all()])

    qualities = sorted([row[0] for row in db.query(
        distinct(Asset.quality)
    ).filter(
        asset_filter,
        Asset.quality.isnot(None)
    ).all()]) or ["pass", "warning", "fail"]

    result = {
        "scenes": scenes,
        "weather": weather,
        "lights": lights,
        "payloadTypes": payload_types,
        "uploaderOrgs": uploader_orgs,
        "classes": classes,
        "qualities": qualities,
    }
    stats_cache.set(cache_key, result)
    return result


@router.get("/batch-quality-summary")
async def get_batch_quality_summary(
    batchIds: str = Query("", description="逗号分隔的批次ID"),
    quality: str = Query("pass", description="质量筛选值"),
    db: Session = Depends(get_db)
):
    """批量查询指定批次中指定质量的资产数量汇总"""
    cache_key = f"batch_quality_summary:{batchIds}:{quality}"
    cached = stats_cache.get(cache_key, STATS_TTL)
    if cached is not None:
        return cached

    from app.models.annotation import Asset

    id_list = [bid.strip() for bid in batchIds.split(",") if bid.strip()]

    conditions = [Asset.deleted_at.is_(None), Asset.quality == quality]
    if id_list:
        conditions.append(Asset.batch_id.in_(id_list))

    total_count = db.query(func.count(Asset.id)).filter(*conditions).scalar() or 0

    per_batch = {}
    if id_list:
        rows = db.query(
            Asset.batch_id, func.count(Asset.id)
        ).filter(*conditions).group_by(Asset.batch_id).all()
        per_batch = {str(row[0]): row[1] for row in rows}

    result = {"totalPassCount": total_count, "perBatchCounts": per_batch}
    stats_cache.set(cache_key, result)
    return result


@router.post("/attribute-distribution")
async def get_attribute_distribution(request: dict, db: Session = Depends(get_db)):
    """类别×属性 交叉分析分布 — 支持 single/matrix 模式"""
    from app.models.annotation import Asset, Annotation
    from app.models.asset_attribute import AssetAttribute
    from app.services.dataset_service import DatasetService, _post_filter_attrs
    import json

    batch_ids = request.get("batchIds", [])
    filters = request.get("filters", {})
    selected_classes = request.get("selectedClasses", [])
    distribution_keys = request.get("distributionKeys", [])
    distribution_metric = request.get("distributionMetric", "targets")
    attr_pairs = request.get("attrPairs", [])

    strategy = get_database_strategy()
    is_dm = strategy.is_dameng()

    # ── Step 1: Build base asset subquery with filters ──
    scene_filter = filters.get("scene", [])
    weather_filter = filters.get("weather", [])
    light_filter = filters.get("light", [])
    uploader_org_filter = filters.get("uploaderOrg", [])
    quality_filter = filters.get("quality", [])
    payload_filter = filters.get("payloadType", [])
    attr_keys_filter = filters.get("attrKeys", [])

    base_q = db.query(Asset.id).filter(Asset.deleted_at.is_(None))

    if batch_ids:
        base_q = base_q.filter(Asset.batch_id.in_(batch_ids))
    if uploader_org_filter:
        base_q = base_q.filter(Asset.uploader_org.in_(uploader_org_filter))
    if quality_filter:
        base_q = base_q.filter(Asset.quality.in_(quality_filter))

    # JOIN AssetAttribute for structured column filtering
    base_q = base_q.join(
        AssetAttribute, Asset.id == AssetAttribute.asset_id
    ).filter(
        AssetAttribute.deleted_at.is_(None)
    )

    if scene_filter:
        base_q = base_q.filter(AssetAttribute.scene.in_(scene_filter))
    if weather_filter:
        base_q = base_q.filter(AssetAttribute.weather.in_(weather_filter))
    if light_filter:
        base_q = base_q.filter(AssetAttribute.light_condition.in_(light_filter))

    # selected_classes: asset must have at least one annotation with a matching class
    if selected_classes:
        base_q = base_q.filter(
            Asset.id.in_(
                db.query(Annotation.asset_id).filter(
                    Annotation.deleted_at.is_(None),
                    Annotation.class_name.in_(selected_classes),
                )
            )
        )

    # ── Step 2: Post-filter by JSON attributes if needed ──
    need_post_filter = bool(attr_keys_filter or attr_pairs or payload_filter)
    if need_post_filter:
        matching_sub = base_q.subquery()
        final_ids = _post_filter_attrs(
            db, matching_sub,
            attr_keys_filter, attr_pairs, payload_filter,
        )
        if not final_ids:
            return {"rows": [], "matrix": None, "stacks": [], "totalTargets": 0, "totalImages": 0, "totalMetric": 0}
        id_filter = final_ids
        image_count = len(final_ids)
    else:
        matching_sub = base_q.subquery()
        id_filter = matching_sub
        image_count = db.query(func.count(matching_sub.c.id)).scalar() or 0

    # ── Step 3: Get annotations joined with asset_attributes ──
    # Build the attribute extraction SQL based on distribution_keys
    if not distribution_keys:
        # No attribute keys specified — return simple class distribution
        class_q = db.query(
            Annotation.class_name,
            func.count(Annotation.id).label("target_count"),
            func.count(distinct(Annotation.asset_id)).label("img_count"),
        ).filter(
            Annotation.deleted_at.is_(None),
            Annotation.class_name.isnot(None),
            Annotation.asset_id.in_(id_filter),
        ).group_by(Annotation.class_name)

        class_rows = class_q.all()
        total_targets = sum(r[1] for r in class_rows)
        total_metric = total_targets if distribution_metric == "targets" else image_count

        rows = []
        for name, tgt, img in class_rows:
            metric = tgt if distribution_metric == "targets" else img
            rows.append({
                "className": name,
                "attrKey": "",
                "attrValue": "",
                "imageCount": img,
                "targetCount": tgt,
                "metricCount": metric,
                "percent": round((metric / max(total_metric, 1)) * 1000) / 10,
            })

        return {
            "rows": rows,
            "matrix": None,
            "stacks": [],
            "totalTargets": total_targets,
            "totalImages": image_count,
            "totalMetric": total_metric,
        }

    # Single key or matrix mode: need to extract attribute values from raw_attributes JSON
    key1 = distribution_keys[0]
    key2 = distribution_keys[1] if len(distribution_keys) >= 2 else None

    # Query annotations joined with asset_attributes
    # Use Python-side extraction for JSON attributes (avoids DB-specific JSON syntax)
    ann_q = db.query(
        Annotation.class_name,
        Annotation.asset_id,
        Annotation.id.label("ann_id"),
    ).filter(
        Annotation.deleted_at.is_(None),
        Annotation.class_name.isnot(None),
        Annotation.asset_id.in_(id_filter),
    )

    ann_rows = ann_q.all()

    # Batch-fetch raw_attributes for the involved assets
    involved_asset_ids = list(set(str(r[1]) for r in ann_rows))
    attr_map = {}
    if involved_asset_ids:
        attr_rows_q = db.query(
            AssetAttribute.asset_id,
            AssetAttribute.raw_attributes,
        ).filter(
            AssetAttribute.asset_id.in_(involved_asset_ids),
            AssetAttribute.deleted_at.is_(None),
        ).all()
        for row in attr_rows_q:
            raw = row[1] or {}
            if isinstance(raw, str):
                try:
                    raw = json.loads(raw)
                except (json.JSONDecodeError, TypeError):
                    raw = {}
            attr_map[str(row[0])] = raw

    # Build distribution buckets
    from collections import defaultdict

    # bucket: (className, attr1Value) or (className, attr1Value, attr2Value) -> {imageIds: set, targetCount: int}
    buckets = defaultdict(lambda: {"imageIds": set(), "targetCount": 0})

    for class_name, asset_id, ann_id in ann_rows:
        raw_attrs = attr_map.get(str(asset_id), {})
        val1 = str(raw_attrs.get(key1, "")) or "未填写" if key1 else ""
        val2 = str(raw_attrs.get(key2, "")) or "未填写" if key2 else ""

        if key2:
            bucket_key = (class_name, val1, val2)
        else:
            bucket_key = (class_name, val1)

        buckets[bucket_key]["imageIds"].add(str(asset_id))
        buckets[bucket_key]["targetCount"] += 1

    total_targets = sum(b["targetCount"] for b in buckets.values())
    total_metric = total_targets if distribution_metric == "targets" else image_count

    # Build rows
    rows = []
    for bucket_key, data in sorted(buckets.items(), key=lambda x: x[1]["targetCount"], reverse=True):
        if key2:
            cn, v1, v2 = bucket_key
        else:
            cn, v1 = bucket_key
            v2 = ""

        img_count = len(data["imageIds"])
        tgt_count = data["targetCount"]
        metric_count = tgt_count if distribution_metric == "targets" else img_count

        rows.append({
            "className": cn,
            "attrKey": key1,
            "attrValue": v1,
            "imageCount": img_count,
            "targetCount": tgt_count,
            "metricCount": metric_count,
            "percent": round((metric_count / max(total_metric, 1)) * 1000) / 10,
            **({"attrKey2": key2, "attrValue2": v2} if key2 else {}),
        })

    # Build matrix if 2 keys
    matrix = None
    stacks = []
    if key2:
        row_values = sorted(set(r.get("attrValue", "") for r in rows))
        col_values = sorted(set(r.get("attrValue2", "") for r in rows))

        cells = []
        for rv in row_values:
            row_cells = []
            for cv in col_values:
                matching = [
                    r for r in rows
                    if r.get("attrValue") == rv and r.get("attrValue2") == cv
                ]
                if matching:
                    row_cells.append({
                        "imageCount": sum(r["imageCount"] for r in matching),
                        "targetCount": sum(r["targetCount"] for r in matching),
                        "metricCount": sum(r["metricCount"] for r in matching),
                    })
                else:
                    row_cells.append({"imageCount": 0, "targetCount": 0, "metricCount": 0})
            cells.append(row_cells)

        matrix = {
            "rowKey": key1,
            "colKey": key2,
            "rowValues": row_values,
            "colValues": col_values,
            "cells": cells,
        }

        # Stacked bar data: group by rowKey, segments by colKey
        for rv in row_values:
            segments = []
            for cv in col_values:
                matching = [r for r in rows if r.get("attrValue") == rv and r.get("attrValue2") == cv]
                metric = sum(r["metricCount"] for r in matching) if matching else 0
                if metric > 0:
                    segments.append({"name": cv, "value": metric})
            if segments:
                stacks.append({"name": rv, "segments": segments})

    return {
        "rows": rows,
        "matrix": matrix,
        "stacks": stacks,
        "totalTargets": total_targets,
        "totalImages": image_count,
        "totalMetric": total_metric,
    }