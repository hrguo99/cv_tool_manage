import json
from typing import List, Optional, Dict, Any
from sqlalchemy.orm import Session
from sqlalchemy import func
from app.models.annotation import Asset, Annotation
from app.models.import_batch import ImportBatch as Batch
from app.repositories.asset import AssetRepository
from app.repositories.batch import BatchRepository


CLASS_COLORS = [
    "#3B82F6", "#EF4444", "#10B981", "#F59E0B",
    "#8B5CF6", "#EC4899", "#06B6D4", "#84CC16",
]


def _scene_from_attrs(attrs: dict) -> str:
    """Extract scene from image attributes."""
    if not attrs:
        return "未填写"
    scene_keys = ["scene", "场景", "环境", "场地"]
    for key in scene_keys:
        if key in attrs and attrs[key]:
            return str(attrs[key])
    return "未填写"


def _value_from_attrs(attrs: dict, keys: List[str], default: str = "未填写") -> str:
    """Extract value from image attributes by trying multiple keys."""
    if not attrs:
        return default
    for key in keys:
        if key in attrs and attrs[key]:
            return str(attrs[key])
    return default


def _asset_classes(asset: Asset) -> List[str]:
    """Get class names from asset annotations."""
    anns = asset.annotations or []
    classes = []
    for ann in anns:
        if ann.class_name:
            classes.append(ann.class_name)
        elif ann.label:
            classes.append(str(ann.label))
    return classes


class DatasetService:
    def __init__(self, session: Session):
        self.session = session
        self.asset_repo = AssetRepository(session)
        self.batch_repo = BatchRepository(session)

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

        Returns:
            imageCount, objectCount, splitCounts, classDistribution,
            sceneDistribution, assetIds
        """
        import logging
        logger = logging.getLogger(__name__)
        logger.info(f"preview_dataset called: batch_ids={batch_ids}, filters={filters}")
        filters = filters or {}
        selected_classes = selected_classes or []
        split_config = split_config or {"train": 80, "val": 10, "test": 10}
        total_metric = 0

        # Build asset query
        conditions = [Asset.deleted_at.is_(None)]

        if batch_ids:
            conditions.append(Asset.batch_id.in_(batch_ids))

        # Filter by scene
        scene_filter = filters.get("scene", [])
        if scene_filter and len(scene_filter) > 0:
            # Need to filter after loading since scene is in JSON
            pass

        # Filter by className (selected classes from annotations)
        # Filter by uploaderOrg
        uploader_org_filter = filters.get("uploaderOrg", [])
        if uploader_org_filter and len(uploader_org_filter) > 0:
            conditions.append(Asset.uploader_org.in_(uploader_org_filter))

        # Filter by quality
        quality_filter = filters.get("quality", [])
        if quality_filter and len(quality_filter) > 0:
            conditions.append(Asset.quality.in_(quality_filter))

        # Filter by light
        # Filter by weather
        # Filter by payloadType
        # These are stored in image_attributes JSON, filter after load

        query = self.session.query(Asset).filter(*conditions)
        all_assets = list(query.all())

        # Load annotations for each asset
        asset_annotations: Dict[str, List[Annotation]] = {}
        for asset in all_assets:
            anns = self.session.query(Annotation).filter(
                Annotation.asset_id == str(asset.id),
                Annotation.deleted_at.is_(None)
            ).all()
            asset_annotations[str(asset.id)] = anns

        # Apply post-load filters
        filtered_assets = []
        for asset in all_assets:
            attrs = {}
            if asset.image_attributes:
                if isinstance(asset.image_attributes, dict):
                    attrs = asset.image_attributes
                else:
                    try:
                        attrs = json.loads(asset.image_attributes)
                    except (json.JSONDecodeError, TypeError):
                        attrs = {}
            logger.info(f"Asset {asset.id} attrs keys: {list(attrs.keys())}, attr_keys_filter: {filters.get('attrKeys', [])},光照 value: {attrs.get('光照')}")

            # Scene filter
            scene_filter = filters.get("scene", [])
            if scene_filter and len(scene_filter) > 0:
                scene = _scene_from_attrs(attrs)
                if scene not in scene_filter and scene != "未填写":
                    continue

            # Class filter - check annotations
            if selected_classes and len(selected_classes) > 0:
                asset_class_names = [ann.class_name for ann in asset_annotations.get(str(asset.id), []) if ann.class_name]
                if not any(cn in selected_classes for cn in asset_class_names):
                    continue

            # Light filter
            light_filter = filters.get("light", [])
            if light_filter and len(light_filter) > 0:
                light = _value_from_attrs(attrs, ["光照", "light", "time_of_day"], "未填写")
                if light not in light_filter and light != "未填写":
                    continue

            # Weather filter
            weather_filter = filters.get("weather", [])
            if weather_filter and len(weather_filter) > 0:
                weather = _value_from_attrs(attrs, ["天气", "weather"], "未填写")
                if weather not in weather_filter and weather != "未填写":
                    continue

            # Payload type filter
            payload_filter = filters.get("payloadType", [])
            if payload_filter and len(payload_filter) > 0:
                payload = _value_from_attrs(attrs, ["载荷类型", "payload_type", "load_type", "sensor_type"], "未填写")
                if payload not in payload_filter and payload != "未填写":
                    continue

            # Quality filter - only pass/warning/fail based on asset.quality
            quality_filter = filters.get("quality", [])
            if quality_filter and len(quality_filter) > 0:
                if asset.quality not in quality_filter:
                    continue

            # Attribute keys filter
            attr_keys_filter = filters.get("attrKeys", [])
            if attr_keys_filter and len(attr_keys_filter) > 0:
                asset_attr_keys = set((attrs or {}).keys())
                if not any(k in asset_attr_keys for k in attr_keys_filter):
                    continue

            # Attribute pairs filter - group by key, values within same key are OR
            attr_pairs_filter = filters.get("attrPairs", [])
            if attr_pairs_filter and len(attr_pairs_filter) > 0:
                # Group pairs by key
                from urllib.parse import unquote
                pairs_by_key: Dict[str, List[str]] = {}
                for pair in attr_pairs_filter:
                    if "=" in pair:
                        key, value = pair.split("=", 1)
                        key = unquote(key)
                        value = unquote(value)
                        if key not in pairs_by_key:
                            pairs_by_key[key] = []
                        pairs_by_key[key].append(value)
                logger.info(f"pairs_by_key = {pairs_by_key}")
                # For each key, asset must match at least one value (OR logic across values for same key)
                pair_matches = True
                for key, values in pairs_by_key.items():
                    asset_value = attrs.get(key)
                    logger.info(f"  checking key={key}, values={values}, asset_value={asset_value}")
                    if asset_value is None or asset_value not in values:
                        pair_matches = False
                        break
                if not pair_matches:
                    continue

            filtered_assets.append(asset)

        # Compute object count (based on filtered_assets, consistent with class_distribution)
        object_count = 0
        for asset in filtered_assets:
            object_count += len(asset_annotations.get(str(asset.id), []))

        # Compute total metric based on distribution_metric
        if distribution_metric == "images":
            total_metric = len(filtered_assets)
        else:
            total_metric = max(object_count, 1)

        # Compute class distribution
        class_map: Dict[str, int] = {}
        for asset in filtered_assets:
            for ann in asset_annotations.get(str(asset.id), []):
                if ann.class_name:
                    class_map[ann.class_name] = class_map.get(ann.class_name, 0) + 1

        class_distribution = [
            {
                "name": name,
                "value": count,  # target count for this class
                "imageCount": sum(1 for asset in filtered_assets if any(ann.class_name == name for ann in asset_annotations.get(str(asset.id), []))),
                "percent": round((count / max(object_count, 1)) * 1000) / 10,
                "metricCount": count if distribution_metric == "targets" else sum(1 for asset in filtered_assets if any(ann.class_name == name for ann in asset_annotations.get(str(asset.id), []))),
                "color": CLASS_COLORS[index % len(CLASS_COLORS)],
            }
            for index, (name, count) in enumerate(sorted(class_map.items(), key=lambda x: -x[1]))
        ]

        # Compute scene distribution
        scene_map: Dict[str, int] = {}
        for asset in filtered_assets:
            attrs = {}
            if asset.image_attributes:
                if isinstance(asset.image_attributes, dict):
                    attrs = asset.image_attributes
                else:
                    try:
                        attrs = json.loads(asset.image_attributes)
                    except (json.JSONDecodeError, TypeError):
                        attrs = {}
            scene = _scene_from_attrs(attrs)
            scene_map[scene] = scene_map.get(scene, 0) + 1

        total_scene_count = max(sum(scene_map.values()), 1)
        scene_distribution = [
            {
                "name": name,
                "value": count,
                "percent": round((count / total_scene_count) * 1000) / 10,
            }
            for name, count in sorted(scene_map.items(), key=lambda x: -x[1])
        ]

        # Compute split counts
        asset_ids = [str(asset.id) for asset in filtered_assets]
        if split_enabled and filtered_assets:
            total = len(filtered_assets)
            ratio_total = max(
                int(split_config.get("train", 80)) +
                int(split_config.get("val", 10)) +
                int(split_config.get("test", 10)),
                1
            )
            train_count = round(total * (int(split_config.get("train", 80)) / ratio_total))
            val_count = round(total * (int(split_config.get("val", 10)) / ratio_total))
            test_count = max(total - train_count - val_count, 0)

            # Compute object count per split
            total_objects = object_count
            train_objects = round(total_objects * (int(split_config.get("train", 80)) / ratio_total))
            val_objects = round(total_objects * (int(split_config.get("val", 10)) / ratio_total))
            test_objects = max(total_objects - train_objects - val_objects, 0)

            split_counts = {
                "train": {"ratio": int(split_config.get("train", 80)), "count": train_count, "objects": train_objects},
                "val": {"ratio": int(split_config.get("val", 10)), "count": val_count, "objects": val_objects},
                "test": {"ratio": int(split_config.get("test", 10)), "count": test_count, "objects": test_objects},
            }
        else:
            split_counts = None

        return {
            "imageCount": len(filtered_assets),
            "objectCount": object_count,
            "splitCounts": split_counts,
            "classDistribution": class_distribution,
            "sceneDistribution": scene_distribution,
            "assetIds": asset_ids,
        }