from typing import Optional, List
from uuid import UUID
from sqlalchemy import and_, or_
from sqlalchemy.orm import Session
from app.models.asset import PendingAsset, PendingAnnotation
from app.models.annotation import Asset, Annotation
from app.repositories.base import BaseRepository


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
        from app.models.annotation import Annotation
        from app.models.asset_attribute import AssetAttribute
        import json

        conditions = [Asset.deleted_at.is_(None)]
        join_asset_attrs = False

        if keyword:
            conditions.append(Asset.file_name.contains(keyword))
        if unit_name:
            conditions.append(Asset.uploader_org == unit_name)
        if batch_name:
            conditions.append(Asset.batch_id == batch_name)
        if batch_id:
            conditions.append(Asset.batch_id == batch_id)
        if quality:
            conditions.append(Asset.quality == quality)
        if class_name:
            class_subquery = self.session.query(Annotation.asset_id).filter(
                Annotation.deleted_at.is_(None),
                Annotation.class_name == class_name
            ).distinct().subquery()
            conditions.append(Asset.id.in_(class_subquery))

        # Attribute filtering - use asset_attributes table when available
        if scene:
            conditions.append(AssetAttribute.scene == scene)
            join_asset_attrs = True
        if light:
            conditions.append(AssetAttribute.light_condition == light)
            join_asset_attrs = True
        if weather:
            conditions.append(AssetAttribute.weather == weather)
            join_asset_attrs = True
        if payload_type:
            # payload_type stored in extra_attributes JSONB
            conditions.append(
                AssetAttribute.extra_attributes.cast(json.String).contains(f'"payload_type":"{payload_type}"')
            )
            join_asset_attrs = True

        # Legacy: attr_key/attr_value still use old JSONB approach on assets table
        if attr_key and attr_value:
            conditions.append(Asset.image_attributes.cast(json.String).contains(f'"{attr_key}":"{attr_value}"'))
        elif attr_key:
            conditions.append(Asset.image_attributes.cast(json.String).contains(f'"{attr_key}"'))

        query = self.session.query(Asset)
        if join_asset_attrs:
            query = query.join(AssetAttribute, Asset.id == AssetAttribute.asset_id)

        q = query.filter(and_(*conditions)).order_by(Asset.created_at.desc())
        offset = (page - 1) * page_size
        q = q.offset(offset).limit(page_size)
        items = list(q.all())

        from sqlalchemy import func
        # Count query must also apply the join if asset_attributes are used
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


class PendingAnnotationRepository(BaseRepository[PendingAnnotation]):
    def __init__(self, session: Session):
        super().__init__(PendingAnnotation, session)

    def list_by_asset_id(self, asset_id: str) -> List[PendingAnnotation]:
        return list(self.session.query(PendingAnnotation).filter(
            PendingAnnotation.asset_id == asset_id,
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

    def delete_by_asset_id(self, asset_id: str) -> bool:
        """Soft delete all annotations for an asset"""
        annotations = self.list_by_asset_id(asset_id)
        for ann in annotations:
            self.soft_delete(ann.id)
        return True