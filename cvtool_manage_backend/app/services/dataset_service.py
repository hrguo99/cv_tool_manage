import json
import logging
from typing import List, Optional, Dict, Any
from urllib.parse import unquote

from sqlalchemy.orm import Session
from sqlalchemy import func, distinct

from app.models.annotation import Asset, Annotation
from app.models.asset_attribute import AssetAttribute
from app.models.import_batch import ImportBatch as Batch

logger = logging.getLogger(__name__)

CLASS_COLORS = [
    "#3B82F6", "#EF4444", "#10B981", "#F59E0B",
    "#8B5CF6", "#EC4899", "#06B6D4", "#84CC16",
]


def _post_filter_attrs(
    session: Session,
    base_subquery,
    attr_keys_filter: List[str],
    attr_pairs_filter: List[str],
    payload_filter: List[str],
) -> List[str]:
    """Post-filter asset IDs by JSON-based attributes (attrKeys/attrPairs/payloadType).
    Only loads raw_attributes + extra_attributes, not full Asset objects."""
    # Pre-parse attrPairs
    pairs_by_key: Dict[str, List[str]] = {}
    if attr_pairs_filter:
        for pair in attr_pairs_filter:
            if "=" in pair:
                key, value = pair.split("=", 1)
                pairs_by_key.setdefault(unquote(key), []).append(unquote(value))

    attr_rows = session.query(
        AssetAttribute.asset_id,
        AssetAttribute.raw_attributes,
        AssetAttribute.extra_attributes,
    ).filter(
        AssetAttribute.asset_id.in_(base_subquery),
        AssetAttribute.deleted_at.is_(None),
    ).all()

    result = []
    for row in attr_rows:
        raw = row.raw_attributes or {}
        if isinstance(raw, str):
            try:
                raw = json.loads(raw)
            except (json.JSONDecodeError, TypeError):
                raw = {}
        extra = row.extra_attributes or {}
        if isinstance(extra, str):
            try:
                extra = json.loads(extra)
            except (json.JSONDecodeError, TypeError):
                extra = {}

        # attrKeys filter
        if attr_keys_filter:
            asset_keys = set(raw.keys())
            if not any(k in asset_keys for k in attr_keys_filter):
                continue

        # attrPairs filter: AND across keys, OR within values
        if pairs_by_key:
            pair_ok = True
            for key, values in pairs_by_key.items():
                asset_value = raw.get(key)
                if asset_value is None or str(asset_value) not in values:
                    pair_ok = False
                    break
            if not pair_ok:
                continue

        # payloadType filter
        if payload_filter:
            payload_val = None
            for key in ["载荷类型", "payload_type", "load_type", "sensor_type"]:
                if key in raw and raw[key]:
                    payload_val = str(raw[key])
                    break
            if not payload_val:
                payload_val = extra.get("payload_type")
                if payload_val:
                    payload_val = str(payload_val)
            if payload_val not in payload_filter:
                continue

        result.append(str(row.asset_id))

    return result


class DatasetService:
    def __init__(self, session: Session):
        self.session = session

    def preview_dataset(
        self,
        batch_ids: List[str],
        filters: dict = None,
        selected_classes: List[str] = None,
        split_config: dict = None,
        split_enabled: bool = False,
        distribution_metric: str = "targets",
    ) -> dict:
        """
        Preview dataset build result without creating a version.

        Optimized: uses SQL-level JOINs and GROUP BY instead of loading
        all assets into memory (eliminates N+1 query problem).
        """
        filters = filters or {}
        selected_classes = selected_classes or []
        split_config = split_config or {"train": 80, "val": 10, "test": 10}

        scene_filter = filters.get("scene", [])
        weather_filter = filters.get("weather", [])
        light_filter = filters.get("light", [])
        uploader_org_filter = filters.get("uploaderOrg", [])
        quality_filter = filters.get("quality", [])
        payload_filter = filters.get("payloadType", [])
        attr_keys_filter = filters.get("attrKeys", [])
        attr_pairs_filter = filters.get("attrPairs", [])

        # ── Step 1: Build base query with SQL-level filters ──
        base_q = self.session.query(Asset.id).filter(
            Asset.deleted_at.is_(None)
        )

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
                    self.session.query(Annotation.asset_id).filter(
                        Annotation.deleted_at.is_(None),
                        Annotation.class_name.in_(selected_classes),
                    )
                )
            )

        # ── Step 2: Determine final matching asset set ──
        need_post_filter = bool(attr_keys_filter or attr_pairs_filter or payload_filter)

        if need_post_filter:
            # Rare path: post-filter by JSON attributes, get Python list
            matching_sub = base_q.subquery()
            final_ids = _post_filter_attrs(
                self.session, matching_sub,
                attr_keys_filter, attr_pairs_filter, payload_filter,
            )
            image_count = len(final_ids)
            # For subsequent queries, use the Python list
            id_filter = final_ids
        else:
            # Common path: use subquery directly — database optimizes the join
            matching_sub = base_q.subquery()
            id_filter = matching_sub
            # Get count from a single COUNT query
            image_count = self.session.query(
                func.count(matching_sub.c.id)
            ).scalar() or 0

        # ── Step 3: Class distribution (1 SQL query) ──
        class_q = self.session.query(
            Annotation.class_name,
            func.count(Annotation.id).label("target_count"),
            func.count(distinct(Annotation.asset_id)).label("image_count"),
        ).filter(
            Annotation.deleted_at.is_(None),
            Annotation.class_name.isnot(None),
            Annotation.asset_id.in_(id_filter),
        ).group_by(
            Annotation.class_name
        ).order_by(
            func.count(Annotation.id).desc()
        )

        class_rows = class_q.all()
        object_count = sum(row[1] for row in class_rows)

        # Sample asset IDs per class (max 50 each) for frontend preview popup
        SAMPLE_LIMIT = 50
        class_sample_ids: Dict[str, List[str]] = {}
        for name, _, _ in class_rows:
            sample = self.session.query(distinct(Annotation.asset_id)).filter(
                Annotation.deleted_at.is_(None),
                Annotation.class_name == name,
                Annotation.asset_id.in_(id_filter),
            ).limit(SAMPLE_LIMIT).all()
            class_sample_ids[name] = [str(row[0]) for row in sample]

        class_distribution = []
        for index, (name, tgt_count, img_count) in enumerate(class_rows):
            metric_count = tgt_count if distribution_metric == "targets" else img_count
            total_metric = object_count if distribution_metric == "targets" else image_count
            percent = round((metric_count / max(total_metric, 1)) * 1000) / 10
            class_distribution.append({
                "name": name,
                "value": tgt_count,
                "imageCount": img_count,
                "percent": percent,
                "metricCount": metric_count,
                "color": CLASS_COLORS[index % len(CLASS_COLORS)],
                "sampleAssetIds": class_sample_ids.get(name, []),
            })

        # ── Step 4: Scene distribution (1 SQL query) ──
        scene_q = self.session.query(
            AssetAttribute.scene,
            func.count(AssetAttribute.id).label("value"),
        ).filter(
            AssetAttribute.deleted_at.is_(None),
            AssetAttribute.asset_id.in_(id_filter),
        ).group_by(
            AssetAttribute.scene
        ).order_by(
            func.count(AssetAttribute.id).desc()
        )

        scene_rows = scene_q.all()
        total_scene = max(sum(row[1] for row in scene_rows), 1)
        scene_distribution = [
            {
                "name": row[0] or "未填写",
                "value": row[1],
                "percent": round((row[1] / total_scene) * 1000) / 10,
            }
            for row in scene_rows
        ]

        # ── Step 5: Split counts (pure arithmetic) ──
        if split_enabled and image_count > 0:
            ratio_total = max(
                int(split_config.get("train", 80))
                + int(split_config.get("val", 10))
                + int(split_config.get("test", 10)),
                1,
            )
            train_ratio = int(split_config.get("train", 80))
            val_ratio = int(split_config.get("val", 10))
            test_ratio = int(split_config.get("test", 10))

            train_count = round(image_count * (train_ratio / ratio_total))
            val_count = round(image_count * (val_ratio / ratio_total))
            test_count = max(image_count - train_count - val_count, 0)

            train_objects = round(object_count * (train_ratio / ratio_total))
            val_objects = round(object_count * (val_ratio / ratio_total))
            test_objects = max(object_count - train_objects - val_objects, 0)

            split_counts = {
                "train": {"ratio": train_ratio, "count": train_count, "objects": train_objects},
                "val": {"ratio": val_ratio, "count": val_count, "objects": val_objects},
                "test": {"ratio": test_ratio, "count": test_count, "objects": test_objects},
            }
        else:
            split_counts = None

        return {
            "imageCount": image_count,
            "objectCount": object_count,
            "splitCounts": split_counts,
            "classDistribution": class_distribution,
            "sceneDistribution": scene_distribution,
        }
