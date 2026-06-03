from typing import Optional, List
from sqlalchemy import and_, func
from sqlalchemy.orm import Session
from app.models.asset_attribute import AssetAttribute
from app.repositories.base import BaseRepository


class AssetAttributeRepository(BaseRepository[AssetAttribute]):
    def __init__(self, session: Session):
        super().__init__(AssetAttribute, session)

    def upsert_by_asset_id(
        self,
        asset_id: str,
        environment: str = '',
        weather: str = '',
        light_condition: str = '',
        scene: str = '',
        raw_attributes: dict = None,
        extra_attributes: dict = None
    ) -> AssetAttribute:
        """Insert or update asset attributes by asset_id"""
        existing = self.session.query(AssetAttribute).filter(
            AssetAttribute.asset_id == asset_id,
            AssetAttribute.deleted_at.is_(None)
        ).first()

        if existing:
            existing.environment = environment
            existing.weather = weather
            existing.light_condition = light_condition
            existing.scene = scene
            if raw_attributes is not None:
                existing.raw_attributes = raw_attributes
            if extra_attributes is not None:
                existing.extra_attributes = extra_attributes
            self.session.flush()
            return existing
        else:
            attr = AssetAttribute(
                asset_id=asset_id,
                environment=environment,
                weather=weather,
                light_condition=light_condition,
                scene=scene,
                raw_attributes=raw_attributes or {},
                extra_attributes=extra_attributes or {}
            )
            self.session.add(attr)
            self.session.flush()
            return attr

    def get_by_asset_id(self, asset_id: str) -> Optional[AssetAttribute]:
        return self.session.query(AssetAttribute).filter(
            AssetAttribute.asset_id == asset_id,
            AssetAttribute.deleted_at.is_(None)
        ).first()

    def delete_by_asset_id(self, asset_id: str) -> bool:
        """Soft delete attribute record by asset_id"""
        attr = self.get_by_asset_id(asset_id)
        if attr:
            attr.deleted_at = func.now()
            self.session.flush()
            return True
        return False

    def bulk_soft_delete_by_asset_ids(self, asset_ids: List[str]) -> bool:
        """Bulk soft delete attribute records by asset_ids"""
        if not asset_ids:
            return True
        self.session.query(AssetAttribute).filter(
            AssetAttribute.asset_id.in_(asset_ids)
        ).update({AssetAttribute.deleted_at: func.now()}, synchronize_session=False)
        return True

    def get_distribution(self, field: str) -> List[dict]:
        """Get value distribution for a specific attribute field"""
        if not hasattr(AssetAttribute, field):
            return []
        field_col = getattr(AssetAttribute, field)
        results = self.session.query(
            field_col,
            func.count(AssetAttribute.id)
        ).filter(
            AssetAttribute.deleted_at.is_(None)
        ).group_by(field_col).all()
        return [{"name": row[0] or "未填写", "value": row[1]} for row in results]

    def upsert_from_image_attributes(self, asset_id: str, image_attributes: dict) -> AssetAttribute:
        """Extract fields from image_attributes and upsert"""
        from app.config.field_registry import FIELD_REGISTRY, extract_core_field, extract_extra_fields

        # Extract core fields
        environment = ''
        weather = ''
        light_condition = ''
        scene = ''

        for target, config in FIELD_REGISTRY.items():
            if config["storage"] == "core":
                source_keys = config["source_keys"]
                value = extract_core_field(source_keys, image_attributes)
                if target == "environment":
                    environment = value
                elif target == "weather":
                    weather = value
                elif target == "light_condition":
                    light_condition = value
                elif target == "scene":
                    scene = value

        # Extract extra fields
        extra = extract_extra_fields(image_attributes)

        return self.upsert_by_asset_id(
            asset_id=asset_id,
            environment=environment,
            weather=weather,
            light_condition=light_condition,
            scene=scene,
            raw_attributes=image_attributes,
            extra_attributes=extra
        )