import json
import uuid
from datetime import datetime
from typing import List, Optional
from uuid import UUID
from sqlalchemy.orm import Session
from app.repositories.batch import BatchRepository
from app.repositories.asset import PendingAssetRepository, AssetRepository, PendingAnnotationRepository
from app.repositories.review import ReviewRecordRepository
from app.repositories.asset_attribute import AssetAttributeRepository
from app.models.annotation import Asset, Annotation


class ReviewService:
    def __init__(self, session: Session):
        self.session = session
        self.batch_repo = BatchRepository(session)
        self.pending_asset_repo = PendingAssetRepository(session)
        self.asset_repo = AssetRepository(session)
        self.pending_annotation_repo = PendingAnnotationRepository(session)
        self.review_record_repo = ReviewRecordRepository(session)
        self.asset_attr_repo = AssetAttributeRepository(session)

    def update_review_config(self, batch_id: UUID, review_ratio: int) -> dict:
        batch = self.batch_repo.update_batch(batch_id, {"review_ratio": review_ratio})
        self.session.commit()
        return {"batchId": str(batch_id), "reviewRatio": review_ratio}

    def generate_review_samples(self, batch_id: UUID, review_ratio: int = 10) -> dict:
        batch = self.batch_repo.find_by_id(batch_id)
        if not batch:
            return None

        pending_assets = self.pending_asset_repo.list_by_batch(batch_id)

        # Calculate expected sample count for this ratio
        expected_count = max(1, min(len(pending_assets), int(len(pending_assets) * review_ratio / 100)))

        # Clear is_sampled on all pending assets for this batch first
        for asset in pending_assets:
            if asset.is_sampled:
                self.pending_asset_repo.update(asset.id, {"is_sampled": False})

        # Generate new samples
        sampled = sorted(pending_assets, key=lambda a: (a.quality == "fail", a.quality == "warning", True))[:expected_count]
        for asset in sampled:
            self.pending_asset_repo.update(asset.id, {"is_sampled": True})

        self.batch_repo.update_batch(batch_id, {
            "sample_count": len(sampled),
            "review_status": "in_progress",
            "status": "in_review"
        })
        self.session.commit()

        # Batch-fetch all annotations for sampled assets (1 query instead of N)
        sampled_ids = [str(asset.id) for asset in sampled]
        all_annotations = self.pending_annotation_repo.list_by_asset_ids(sampled_ids)
        ann_by_asset = {}
        for ann in all_annotations:
            ann_by_asset.setdefault(str(ann.asset_id), []).append(ann)

        samples = []
        for asset in sampled:
            annotations = ann_by_asset.get(str(asset.id), [])
            boxes = []
            for ann in annotations:
                attrs = json.loads(ann.attributes) if ann.attributes and ann.attributes != "{}" else {}
                # Parse anchor
                anchor = {}
                if ann.anchor:
                    try:
                        anchor = json.loads(ann.anchor) if isinstance(ann.anchor, str) else ann.anchor
                    except:
                        pass
                # If anchor is empty but attributes has coordinates, use those
                if not anchor and attrs:
                    anchor = {
                        "x1": float(attrs.get("水平框xmin") or attrs.get("x1") or 0),
                        "y1": float(attrs.get("水平框ymin") or attrs.get("y1") or 0),
                        "x2": float(attrs.get("水平框xmax") or attrs.get("x2") or 0),
                        "y2": float(attrs.get("水平框ymax") or attrs.get("y2") or 0),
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
                    "attributes": attrs,
                    "description": ann.description or ""
                })

            image_attrs = {}
            if asset.issues:
                try:
                    issues = json.loads(asset.issues)
                    for issue in issues:
                        if issue.get("type") == "attr_missing":
                            image_attrs[issue.get("attr", "")] = ""
                except:
                    pass

            # Format annotations for descriptionAnnotations
            description_annotations = []
            for ann in annotations:
                ann_attrs = json.loads(ann.attributes) if ann.attributes and ann.attributes != "{}" else {}
                ann_anchor = {}
                if ann.anchor:
                    try:
                        ann_anchor = json.loads(ann.anchor) if isinstance(ann.anchor, str) else ann.anchor
                    except:
                        pass
                description_annotations.append({
                    "id": str(ann.id),
                    "class_name": ann.class_name,
                    "label": ann.label,
                    "target_id": ann.target_id,
                    "anchor": ann_anchor,
                    "attributes": ann_attrs,
                    "description": ann.description or ""
                })

            samples.append({
                "assetId": str(asset.id),
                "fileName": asset.file_name,
                "imageUrl": f"/api/v1/pending-assets/{asset.asset_no}/image",
                "thumbnailUrl": f"/api/v1/pending-assets/{asset.asset_no}/image",
                "width": asset.width or 0,
                "height": asset.height or 0,
                "boxes": boxes,
                "attrs": asset.image_attributes or {},
                "descriptionAnnotations": description_annotations,
                "quality": asset.quality or "pass",
                "decision": asset.sample_decision or "pending",
                "isSampled": asset.is_sampled or True
            })

        return {"batchId": str(batch_id), "sampleCount": len(sampled), "samples": samples}

    def submit_decision(self, asset_id: UUID, decision: str, reviewer_id: UUID, note: str = "") -> dict:
        asset = self.pending_asset_repo.update_decision(asset_id, decision, reviewer_id)
        if not asset:
            return None

        # When decision is fail, update the pending asset's quality for statistics
        if decision == "fail":
            self.pending_asset_repo.update(asset_id, {"quality": "fail"})

        passed = 1 if decision == "pass" else 0
        failed = 1 if decision == "fail" else 0

        batch = self.batch_repo.find_by_id(asset.batch_id)
        self.batch_repo.update_batch(asset.batch_id, {
            "passed_sample_count": (batch.passed_sample_count or 0) + passed,
            "failed_sample_count": (batch.failed_sample_count or 0) + failed
        })
        self.session.commit()

        return {
            "assetId": str(asset_id),
            "decision": decision,
            "note": note
        }

    def stock_in_batch(self, batch_id: UUID, reviewer_id: UUID) -> dict:
        batch = self.batch_repo.find_by_id(batch_id)
        if not batch:
            return None

        pending_assets = self.pending_asset_repo.list_by_batch(batch_id)

        for p_asset in pending_assets:
            # Skip if asset already exists
            existing = self.asset_repo.find_by_asset_no(p_asset.asset_no)
            if existing:
                continue

            # Create the asset
            asset = Asset(
                asset_no=p_asset.asset_no,
                file_name=p_asset.file_name,
                batch_id=str(batch.id),
                uploader_org=batch.uploader_org,
                image_key=p_asset.image_key,
                quality=p_asset.quality or "pass",
                width=p_asset.width,
                height=p_asset.height,
                image_attributes=p_asset.image_attributes or {}
            )
            self.session.add(asset)
            self.session.flush()

            # Extract and upsert asset attributes
            self.asset_attr_repo.upsert_from_image_attributes(str(asset.id), p_asset.image_attributes or {})

            # Copy PendingAnnotation to Annotation
            pending_annotations = self.pending_annotation_repo.list_by_asset_id(str(p_asset.id))
            for p_ann in pending_annotations:
                # Parse attributes from JSON string to dict (same logic as generate_review_samples)
                ann_attrs_raw = p_ann.attributes
                ann_attrs = {}
                if isinstance(ann_attrs_raw, str) and ann_attrs_raw not in ("{}", ""):
                    try:
                        ann_attrs = json.loads(ann_attrs_raw)
                    except:
                        ann_attrs = {}
                elif isinstance(ann_attrs_raw, dict):
                    ann_attrs = ann_attrs_raw

                ann = Annotation(
                    asset_id=str(asset.id),
                    annotation_type=p_ann.annotation_type,
                    class_id=p_ann.class_id,
                    class_name=p_ann.class_name,
                    label=p_ann.label,
                    x=p_ann.x,
                    y=p_ann.y,
                    w=p_ann.w,
                    h=p_ann.h,
                    yolo_raw=p_ann.yolo_raw,
                    attributes=ann_attrs,
                    description=p_ann.description,
                    bbox_index=p_ann.bbox_index,
                    target_id=p_ann.target_id,
                    anchor=p_ann.anchor
                )
                self.session.add(ann)

        record_no = f"R-{datetime.now().strftime('%Y%m%d%H%M%S')}-{uuid.uuid4().hex[:6].upper()}"
        self.review_record_repo.create_record(
            record_no=record_no,
            batch_id=batch_id,
            batch_name=batch.batch_name,
            uploader_org=batch.uploader_org,
            image_count=batch.image_count,
            object_count=batch.object_count,
            sample_count=batch.sample_count,
            reviewer_id=reviewer_id,
            decision="pass"
        )

        self.batch_repo.update_batch(batch_id, {
            "status": "in_stock",
            "review_status": "passed",
            "stocked_at": datetime.utcnow()
        })
        self.session.commit()

        return {
            "batchId": str(batch_id),
            "stockStatus": "已入库",
            "reviewStatus": "已质检",
            "imageCount": batch.image_count,
            "objectCount": batch.object_count,
            "recordNo": record_no,
            "sampleCount": batch.sample_count or 0,
            "passCount": batch.passed_sample_count or 0,
            "failCount": batch.failed_sample_count or 0,
            "reviewedAt": datetime.utcnow().isoformat(),
        }

    def reject_delete_batch(self, batch_id: UUID, reason: str, reviewer_id: UUID) -> dict:
        batch = self.batch_repo.find_by_id(batch_id)
        if not batch:
            return None

        record_no = f"R-{datetime.now().strftime('%Y%m%d%H%M%S')}-{uuid.uuid4().hex[:6].upper()}"
        self.review_record_repo.create_record(
            record_no=record_no,
            batch_id=batch_id,
            batch_name=batch.batch_name,
            uploader_org=batch.uploader_org,
            image_count=batch.image_count,
            object_count=batch.object_count,
            sample_count=batch.sample_count,
            reviewer_id=reviewer_id,
            decision="fail",
            reject_reason=reason
        )

        self.batch_repo.update_status(batch_id, "rejected")
        self.batch_repo.update_batch(batch_id, {"review_status": "failed"})
        self.session.commit()

        return {
            "batchId": str(batch_id),
            "status": "rejected",
            "reason": reason,
            "recordNo": record_no,
            "sampleCount": batch.sample_count or 0,
            "passCount": batch.passed_sample_count or 0,
            "failCount": batch.failed_sample_count or 0,
            "imageCount": batch.image_count or 0,
            "objectCount": batch.object_count or 0,
            "reviewedAt": datetime.utcnow().isoformat(),
        }

    def list_review_records(self, batch_id: UUID = None, page: int = 1, page_size: int = 20):
        items, total = self.review_record_repo.list_records(
            batch_id=batch_id,
            page=page,
            page_size=page_size
        )
        self.session.commit()
        return items, total