from fastapi import APIRouter
from app.api.v1 import auth, units, users, dashboard, import_batches, review, assets, dataset_versions, export_tasks, pending_assets, stats

router = APIRouter(prefix="/api/v1")

router.include_router(auth.router)
router.include_router(units.router)
router.include_router(users.router)
router.include_router(dashboard.router)
router.include_router(import_batches.router)
router.include_router(review.router)
router.include_router(assets.router)
router.include_router(dataset_versions.router)
router.include_router(export_tasks.router)
router.include_router(pending_assets.router)
router.include_router(stats.router)