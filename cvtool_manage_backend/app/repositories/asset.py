from typing import Optional, List, Dict, Any
from uuid import UUID
from sqlalchemy import and_, or_
from sqlalchemy.orm import Session
from app.models.asset import PendingAsset, PendingAnnotation
from app.models.annotation import Asset, Annotation
from app.repositories.base import BaseRepository


class AssetFilterOptions:
    """Filter options for listing assets, reducing method signature complexity."""

    def __init__(
        self,
        keyword: str = None,
        unit_name: str = None,
        batch_name: str = None,
        batch_id: str = None,
        class_name: str = None,
        scene: str = None,
        light: str = None,
        weather: str = None,
        payload_type: str = None,
        quality: str = None,
        attr_key: str = None,
        attr_value: str = None,
    ):
        self.keyword = keyword
        self.unit_name = unit_name
        self.batch_name = batch_name
        self.batch_id = batch_id
        self.class_name = class_name
        self.scene = scene
        self.light = light
        self.weather = weather
        self.payload_type = payload_type
        self.quality = quality
        self.attr_key = attr_key
        self.attr_value = attr_value

    def to_conditions(self, session: Session) -> tuple:
        """Convert filter options to SQLAlchemy conditions and join flag."""
        from app.models.annotation import Annotation
        from app.models.asset_attribute import AssetAttribute
        from app.core.database_strategy import get_database_strategy
        import json

        strategy = get_database_strategy()
        is_dm = strategy.is_dameng()

        conditions = [Asset.deleted_at.is_(None)]
        join_asset_attrs = False

        if self.keyword:
            conditions.append(Asset.file_name.contains(self.keyword))
        if self.unit_name:
            conditions.append(Asset.uploader_org == self.unit_name)
        if self.batch_name:
            conditions.append(Asset.batch_id == self.batch_name)
        if self.batch_id:
            conditions.append(Asset.batch_id == self.batch_id)
        if self.quality:
            conditions.append(Asset.quality == self.quality)
        if self.class_name:
            class_subquery = session.query(Annotation.asset_id).filter(
                Annotation.deleted_at.is_(None),
                Annotation.class_name == self.class_name
            ).distinct().subquery()
            conditions.append(Asset.id.in_(class_subquery))

        if self.scene:
            conditions.append(AssetAttribute.scene == self.scene)
            join_asset_attrs = True
        if self.light:
            conditions.append(AssetAttribute.light_condition == self.light)
            join_asset_attrs = True
        if self.weather:
            conditions.append(AssetAttribute.weather == self.weather)
            join_asset_attrs = True
        if self.payload_type:
            if is_dm:
                # DaMeng: use JSON_VALUE function
                conditions.append(
                    AssetAttribute.extra_attributes.cast(json.String).contains(f'"payload_type":"{self.payload_type}"')
                )
            else:
                # PostgreSQL: use JSONB ->> operator
                conditions.append(
                    AssetAttribute.extra_attributes.cast(json.String).contains(f'"payload_type":"{self.payload_type}"')
                )
            join_asset_attrs = True

        if self.attr_key and self.attr_value:
            conditions.append(Asset.image_attributes.cast(json.String).contains(f'"{self.attr_key}":"{self.attr_value}"'))
        elif self.attr_key:
            conditions.append(Asset.image_attributes.cast(json.String).contains(f'"{self.attr_key}"'))

        return conditions, join_asset_attrs


class AssetRepository(BaseRepository[Asset]):
    def __init__(self, session: Session):
        super().__init__(Asset, session)

    def find_by_id(self, id: UUID) -> Optional[Asset]:
        return self.get_by_id(id)

    def find_by_asset_no(self, asset_no: str) -> Optional[Asset]:
        return self.session.query(Asset).filter(
            Asset.asset_no == asset_no,
            Asset.deleted_at.is_(None)
        ).first()

    def create_asset(
        self,
        asset_no: str,
        file_name: str,
        batch_id: UUID = None,
        uploader_org: str = None,
        image_key: str = None,
        quality: str = None,
        width: int = None,
        height: int = None,
        image_attributes: dict = None
    ) -> Asset:
        import json
        asset = Asset(
            asset_no=asset_no,
            file_name=file_name,
            batch_id=batch_id,
            uploader_org=uploader_org,
            image_key=image_key,
            quality=quality,
            width=width,
            height=height,
            image_attributes=json.dumps(image_attributes) if image_attributes else "{}"
        )
        return self.create(asset)

    def update_asset(self, id: UUID, data: dict) -> Optional[Asset]:
        return self.update(id, data)

    def delete_asset(self, id: UUID) -> bool:
        return self.soft_delete(id)

    def list_asset_ids_by_batch(self, batch_id: UUID) -> List[str]:
        """List all asset IDs for a batch (for bulk operations)"""
        return [str(a.id) for a in self.session.query(Asset.id).filter(
            Asset.batch_id == str(batch_id),
            Asset.deleted_at.is_(None)
        ).all()]

    def bulk_soft_delete(self, asset_ids: List[str]) -> bool:
        """Bulk soft delete assets by their IDs"""
        if not asset_ids:
            return True
        from datetime import datetime
        self.session.query(Asset).filter(
            Asset.id.in_(asset_ids)
        ).update({Asset.deleted_at: datetime.utcnow()}, synchronize_session=False)
        return True

    def list_assets_by_batch(self, batch_id: UUID):
        return list(self.session.query(Asset).filter(
            Asset.batch_id == str(batch_id),
            Asset.deleted_at.is_(None)
        ).all())

    def list_assets(
        self,
        keyword: str = None,
        unit_name: str = None,
        batch_name: str = None,
        batch_id: str = None,
        class_name: str = None,
        scene: str = None,
        light: str = None,
        weather: str = None,
        payload_type: str = None,
        quality: str = None,
        attr_key: str = None,
        attr_value: str = None,
        page: int = 1,
        page_size: int = 20
    ):
        from app.models.asset_attribute import AssetAttribute
        from sqlalchemy import func

        filter_opts = AssetFilterOptions(
            keyword=keyword,
            unit_name=unit_name,
            batch_name=batch_name,
            batch_id=batch_id,
            class_name=class_name,
            scene=scene,
            light=light,
            weather=weather,
            payload_type=payload_type,
            quality=quality,
            attr_key=attr_key,
            attr_value=attr_value,
        )
        conditions, join_asset_attrs = filter_opts.to_conditions(self.session)

        query = self.session.query(Asset)
        if join_asset_attrs:
            query = query.join(AssetAttribute, Asset.id == AssetAttribute.asset_id)

        q = query.filter(and_(*conditions)).order_by(Asset.created_at.desc())
        offset = (page - 1) * page_size
        q = q.offset(offset).limit(page_size)
        items = list(q.all())

        count_query = self.session.query(func.count()).select_from(Asset)
        if join_asset_attrs:
            count_query = count_query.join(AssetAttribute, Asset.id == AssetAttribute.asset_id)
        total = count_query.filter(and_(*conditions)).scalar()

        return items, total

    def list_assets_with_filter(self, filter_opts: AssetFilterOptions, page: int = 1, page_size: int = 20):
        """List assets using AssetFilterOptions object."""
        from app.models.asset_attribute import AssetAttribute
        from sqlalchemy import func

        conditions, join_asset_attrs = filter_opts.to_conditions(self.session)

        query = self.session.query(Asset)
        if join_asset_attrs:
            query = query.join(AssetAttribute, Asset.id == AssetAttribute.asset_id)

        q = query.filter(and_(*conditions)).order_by(Asset.created_at.desc())
        offset = (page - 1) * page_size
        q = q.offset(offset).limit(page_size)
        items = list(q.all())

        count_query = self.session.query(func.count()).select_from(Asset)
        if join_asset_attrs:
            count_query = count_query.join(AssetAttribute, Asset.id == AssetAttribute.asset_id)
        total = count_query.filter(and_(*conditions)).scalar()

        return items, total


class PendingAssetRepository(BaseRepository[PendingAsset]):
    def __init__(self, session: Session):
        super().__init__(PendingAsset, session)

    def find_by_asset_no(self, asset_no: str) -> Optional[PendingAsset]:
        return self.session.query(PendingAsset).filter(
            PendingAsset.asset_no == asset_no,
            PendingAsset.deleted_at.is_(None)
        ).first()

    def list_by_batch(self, batch_id: UUID) -> List[PendingAsset]:
        return list(self.session.query(PendingAsset).filter(
            PendingAsset.batch_id == str(batch_id),
            PendingAsset.deleted_at.is_(None)
        ).all())

    def list_sampled(self, batch_id: UUID) -> List[PendingAsset]:
        return list(self.session.query(PendingAsset).filter(
            PendingAsset.batch_id == str(batch_id),
            PendingAsset.is_sampled == True,
            PendingAsset.deleted_at.is_(None)
        ).all())

    def update_decision(self, id: UUID, decision: str, reviewer_id: UUID) -> Optional[PendingAsset]:
        from datetime import datetime
        data = {
            "sample_decision": decision,
            "reviewer_id": reviewer_id,
            "reviewed_at": datetime.utcnow(),
            "review_status": "reviewed"
        }
        return self.update(id, data)

    def list_pending_asset_ids_by_batch(self, batch_id: UUID) -> List[str]:
        """List all pending asset IDs for a batch (for bulk operations)"""
        return [str(a.id) for a in self.session.query(PendingAsset.id).filter(
            PendingAsset.batch_id == str(batch_id),
            PendingAsset.deleted_at.is_(None)
        ).all()]

    def bulk_soft_delete_pending_assets(self, asset_ids: List[str]) -> bool:
        """Bulk soft delete pending assets by their IDs"""
        if not asset_ids:
            return True
        from datetime import datetime
        self.session.query(PendingAsset).filter(
            PendingAsset.id.in_(asset_ids)
        ).update({PendingAsset.deleted_at: datetime.utcnow()}, synchronize_session=False)
        return True


class PendingAnnotationRepository(BaseRepository[PendingAnnotation]):
    def __init__(self, session: Session):
        super().__init__(PendingAnnotation, session)

    def list_by_asset_id(self, asset_id: str) -> List[PendingAnnotation]:
        return list(self.session.query(PendingAnnotation).filter(
            PendingAnnotation.asset_id == asset_id,
            PendingAnnotation.deleted_at.is_(None)
        ).all())

    def list_by_asset_ids(self, asset_ids: List[str]) -> List[PendingAnnotation]:
        """Batch fetch pending annotations for multiple assets."""
        if not asset_ids:
            return []
        return list(self.session.query(PendingAnnotation).filter(
            PendingAnnotation.asset_id.in_(asset_ids),
            PendingAnnotation.deleted_at.is_(None)
        ).all())


class AnnotationRepository(BaseRepository[Annotation]):
    def __init__(self, session: Session):
        super().__init__(Annotation, session)

    def list_by_asset_id(self, asset_id: str) -> List[Annotation]:
        return list(self.session.query(Annotation).filter(
            Annotation.asset_id == asset_id,
            Annotation.deleted_at.is_(None)
        ).all())

    def list_by_asset_ids(self, asset_ids: List[str]) -> List[Annotation]:
        """Batch fetch annotations for multiple assets."""
        if not asset_ids:
            return []
        return list(self.session.query(Annotation).filter(
            Annotation.asset_id.in_(asset_ids),
            Annotation.deleted_at.is_(None)
        ).all())

    def delete_by_asset_id(self, asset_id: str) -> bool:
        """Soft delete all annotations for an asset"""
        annotations = self.list_by_asset_id(asset_id)
        for ann in annotations:
            self.soft_delete(ann.id)
        return True

    def bulk_soft_delete(self, annotation_ids: List[str]) -> bool:
        """Bulk soft delete annotations by their IDs"""
        if not annotation_ids:
            return True
        from datetime import datetime
        self.session.query(Annotation).filter(
            Annotation.id.in_(annotation_ids)
        ).update({Annotation.deleted_at: datetime.utcnow()}, synchronize_session=False)
        return True