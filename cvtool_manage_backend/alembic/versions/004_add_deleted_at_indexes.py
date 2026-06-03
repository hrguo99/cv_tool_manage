"""add deleted_at indexes for performance

Revision ID: 004
Revises: 003
Create Date: 2026-06-01

"""
from alembic import op


revision = '004'
down_revision = '003'
branch_labels = None
depends_on = None


def upgrade() -> None:
    # --- 高频查询复合索引 ---
    # annotations: 按 asset_id 查标注 (N+1 修复后仍需要)
    op.create_index('idx_annotations_asset_id_deleted_at', 'annotations', ['asset_id', 'deleted_at'])
    # annotations: 按 class_name 过滤资产 (子查询)
    op.create_index('idx_annotations_class_name_deleted_at', 'annotations', ['class_name', 'deleted_at'])
    # assets: 分页排序 (ORDER BY created_at DESC)
    op.create_index('idx_assets_created_at_deleted_at', 'assets', ['created_at', 'deleted_at'])
    # pending_assets: 按批次查
    op.create_index('idx_pending_assets_batch_id_deleted_at', 'pending_assets', ['batch_id', 'deleted_at'])
    # pending_annotations: 按 asset_id 查
    op.create_index('idx_pending_annotations_asset_id_deleted_at', 'pending_annotations', ['asset_id', 'deleted_at'])
    # asset_attributes: JOIN assets 时用
    op.create_index('idx_asset_attributes_asset_id_deleted_at', 'asset_attributes', ['asset_id', 'deleted_at'])
    # import_batches: 按状态过滤
    op.create_index('idx_import_batches_status_deleted_at', 'import_batches', ['status', 'deleted_at'])
    # review_records: 按批次查
    op.create_index('idx_review_records_batch_id_deleted_at', 'review_records', ['batch_id', 'deleted_at'])

    # --- 单列 deleted_at 索引 (其余表) ---
    op.create_index('idx_users_deleted_at', 'users', ['deleted_at'])
    op.create_index('idx_units_deleted_at', 'units', ['deleted_at'])
    op.create_index('idx_dataset_versions_deleted_at', 'dataset_versions', ['deleted_at'])
    op.create_index('idx_export_tasks_deleted_at', 'export_tasks', ['deleted_at'])


def downgrade() -> None:
    op.drop_index('idx_export_tasks_deleted_at', 'export_tasks')
    op.drop_index('idx_dataset_versions_deleted_at', 'dataset_versions')
    op.drop_index('idx_units_deleted_at', 'units')
    op.drop_index('idx_users_deleted_at', 'users')
    op.drop_index('idx_review_records_batch_id_deleted_at', 'review_records')
    op.drop_index('idx_import_batches_status_deleted_at', 'import_batches')
    op.drop_index('idx_asset_attributes_asset_id_deleted_at', 'asset_attributes')
    op.drop_index('idx_pending_annotations_asset_id_deleted_at', 'pending_annotations')
    op.drop_index('idx_pending_assets_batch_id_deleted_at', 'pending_assets')
    op.drop_index('idx_assets_created_at_deleted_at', 'assets')
    op.drop_index('idx_annotations_class_name_deleted_at', 'annotations')
    op.drop_index('idx_annotations_asset_id_deleted_at', 'annotations')
