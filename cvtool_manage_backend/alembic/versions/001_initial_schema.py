"""initial schema

Revision ID: 001
Revises:
Create Date: 2026-05-25

"""
from alembic import op
import sqlalchemy as sa
from alembic import context


revision = '001'
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    # units table
    op.create_table('units',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('name', sa.String(length=100), nullable=False),
        sa.Column('level1', sa.String(length=100), nullable=True),
        sa.Column('level2', sa.String(length=100), nullable=True),
        sa.Column('level3', sa.String(length=100), nullable=True),
        sa.Column('level4', sa.String(length=100), nullable=True),
        sa.Column('full_name', sa.String(length=500), nullable=True),
        sa.Column('parent_id', sa.UUID(), nullable=True),
        sa.Column('contact', sa.String(length=100), nullable=True),
        sa.Column('description', sa.Text(), nullable=True),
        sa.Column('status', sa.String(length=20), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=True),
        sa.Column('updated_at', sa.DateTime(), nullable=True),
        sa.Column('deleted_at', sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index('idx_units_status', 'units', ['status'])
    op.create_index('idx_units_parent_id', 'units', ['parent_id'])

    # users table
    op.create_table('users',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('username', sa.String(length=50), nullable=False),
        sa.Column('password_hash', sa.String(length=255), nullable=False),
        sa.Column('name', sa.String(length=100), nullable=False),
        sa.Column('role', sa.String(length=50), nullable=False),
        sa.Column('unit_id', sa.UUID(), nullable=True),
        sa.Column('unit_name', sa.String(length=100), nullable=True),
        sa.Column('status', sa.String(length=20), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=True),
        sa.Column('updated_at', sa.DateTime(), nullable=True),
        sa.Column('deleted_at', sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(['unit_id'], ['units.id']),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('username')
    )
    op.create_index('idx_users_role', 'users', ['role'])
    op.create_index('idx_users_unit_id', 'users', ['unit_id'])
    op.create_index('idx_users_status', 'users', ['status'])

    # import_batches table
    op.create_table('import_batches',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('batch_no', sa.String(length=50), nullable=False),
        sa.Column('batch_name', sa.String(length=200), nullable=False),
        sa.Column('uploader_org', sa.String(length=200), nullable=True),
        sa.Column('uploader_id', sa.UUID(), nullable=True),
        sa.Column('source_type', sa.String(length=50), nullable=True),
        sa.Column('status', sa.String(length=50), nullable=True),
        sa.Column('review_status', sa.String(length=50), nullable=True),
        sa.Column('review_ratio', sa.Integer(), nullable=True),
        sa.Column('sample_count', sa.Integer(), nullable=True),
        sa.Column('passed_sample_count', sa.Integer(), nullable=True),
        sa.Column('failed_sample_count', sa.Integer(), nullable=True),
        sa.Column('image_count', sa.Integer(), nullable=True),
        sa.Column('object_count', sa.Integer(), nullable=True),
        sa.Column('class_count', sa.Integer(), nullable=True),
        sa.Column('classes', sa.JSON(), nullable=True),
        sa.Column('file_key', sa.String(length=500), nullable=True),
        sa.Column('file_size', sa.BigInteger(), nullable=True),
        sa.Column('parse_warnings', sa.JSON(), nullable=True),
        sa.Column('stocked_at', sa.DateTime(), nullable=True),
        sa.Column('review_finished_at', sa.DateTime(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=True),
        sa.Column('updated_at', sa.DateTime(), nullable=True),
        sa.Column('deleted_at', sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('batch_no')
    )
    op.create_index('idx_import_batches_status', 'import_batches', ['status'])
    op.create_index('idx_import_batches_review_status', 'import_batches', ['review_status'])
    op.create_index('idx_import_batches_uploader_org', 'import_batches', ['uploader_org'])
    op.create_index('idx_import_batches_created_at', 'import_batches', ['created_at'])

    # pending_assets table
    op.create_table('pending_assets',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('asset_no', sa.String(length=50), nullable=False),
        sa.Column('batch_id', sa.UUID(), nullable=False),
        sa.Column('file_name', sa.String(length=255), nullable=False),
        sa.Column('original_path', sa.String(length=500), nullable=True),
        sa.Column('width', sa.Integer(), nullable=True),
        sa.Column('height', sa.Integer(), nullable=True),
        sa.Column('image_key', sa.String(length=500), nullable=True),
        sa.Column('quality', sa.String(length=20), nullable=True),
        sa.Column('issues', sa.JSON(), nullable=True),
        sa.Column('is_sampled', sa.Boolean(), nullable=True),
        sa.Column('sample_decision', sa.String(length=20), nullable=True),
        sa.Column('review_status', sa.String(length=20), nullable=True),
        sa.Column('reviewer_id', sa.UUID(), nullable=True),
        sa.Column('reviewed_at', sa.DateTime(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=True),
        sa.Column('updated_at', sa.DateTime(), nullable=True),
        sa.Column('deleted_at', sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(['batch_id'], ['import_batches.id']),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('asset_no')
    )
    op.create_index('idx_pending_assets_batch_id', 'pending_assets', ['batch_id'])
    op.create_index('idx_pending_assets_quality', 'pending_assets', ['quality'])
    op.create_index('idx_pending_assets_is_sampled', 'pending_assets', ['is_sampled'])

    # pending_annotations table
    op.create_table('pending_annotations',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('asset_id', sa.UUID(), nullable=False),
        sa.Column('annotation_type', sa.String(length=20), nullable=True),
        sa.Column('class_id', sa.Integer(), nullable=True),
        sa.Column('class_name', sa.String(length=100), nullable=True),
        sa.Column('label', sa.String(length=100), nullable=True),
        sa.Column('x', sa.String(length=20), nullable=True),
        sa.Column('y', sa.String(length=20), nullable=True),
        sa.Column('w', sa.String(length=20), nullable=True),
        sa.Column('h', sa.String(length=20), nullable=True),
        sa.Column('yolo_raw', sa.JSON(), nullable=True),
        sa.Column('attributes', sa.JSON(), nullable=True),
        sa.Column('description', sa.Text(), nullable=True),
        sa.Column('bbox_index', sa.Integer(), nullable=True),
        sa.Column('target_id', sa.String(length=50), nullable=True),
        sa.Column('anchor', sa.JSON(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=True),
        sa.Column('updated_at', sa.DateTime(), nullable=True),
        sa.Column('deleted_at', sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(['asset_id'], ['pending_assets.id']),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index('idx_pending_annotations_asset_id', 'pending_annotations', ['asset_id'])
    op.create_index('idx_pending_annotations_class_name', 'pending_annotations', ['class_name'])

    # assets table
    op.create_table('assets',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('asset_no', sa.String(length=50), nullable=False),
        sa.Column('batch_id', sa.UUID(), nullable=True),
        sa.Column('file_name', sa.String(length=255), nullable=False),
        sa.Column('original_path', sa.String(length=500), nullable=True),
        sa.Column('uploader_org', sa.String(length=200), nullable=True),
        sa.Column('width', sa.Integer(), nullable=True),
        sa.Column('height', sa.Integer(), nullable=True),
        sa.Column('image_key', sa.String(length=500), nullable=True),
        sa.Column('thumbnail_key', sa.String(length=500), nullable=True),
        sa.Column('quality', sa.String(length=20), nullable=True),
        sa.Column('review_fix_required', sa.Boolean(), nullable=True),
        sa.Column('image_attributes', sa.JSON(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=True),
        sa.Column('updated_at', sa.DateTime(), nullable=True),
        sa.Column('deleted_at', sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(['batch_id'], ['import_batches.id']),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('asset_no')
    )
    op.create_index('idx_assets_batch_id', 'assets', ['batch_id'])
    op.create_index('idx_assets_quality', 'assets', ['quality'])
    op.create_index('idx_assets_uploader_org', 'assets', ['uploader_org'])
    op.create_index('idx_assets_created_at', 'assets', ['created_at'])

    # annotations table
    op.create_table('annotations',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('asset_id', sa.UUID(), nullable=False),
        sa.Column('annotation_type', sa.String(length=20), nullable=True),
        sa.Column('class_id', sa.Integer(), nullable=True),
        sa.Column('class_name', sa.String(length=100), nullable=True),
        sa.Column('label', sa.String(length=100), nullable=True),
        sa.Column('x', sa.String(length=20), nullable=True),
        sa.Column('y', sa.String(length=20), nullable=True),
        sa.Column('w', sa.String(length=20), nullable=True),
        sa.Column('h', sa.String(length=20), nullable=True),
        sa.Column('yolo_raw', sa.JSON(), nullable=True),
        sa.Column('color', sa.String(length=20), nullable=True),
        sa.Column('attributes', sa.JSON(), nullable=True),
        sa.Column('description', sa.Text(), nullable=True),
        sa.Column('bbox_index', sa.Integer(), nullable=True),
        sa.Column('target_id', sa.String(length=50), nullable=True),
        sa.Column('anchor', sa.JSON(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=True),
        sa.Column('updated_at', sa.DateTime(), nullable=True),
        sa.Column('deleted_at', sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(['asset_id'], ['assets.id']),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index('idx_annotations_asset_id', 'annotations', ['asset_id'])
    op.create_index('idx_annotations_class_name', 'annotations', ['class_name'])

    # review_records table
    op.create_table('review_records',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('record_no', sa.String(length=50), nullable=False),
        sa.Column('batch_id', sa.UUID(), nullable=False),
        sa.Column('batch_name', sa.String(length=200), nullable=True),
        sa.Column('uploader_org', sa.String(length=200), nullable=True),
        sa.Column('image_count', sa.Integer(), nullable=True),
        sa.Column('object_count', sa.Integer(), nullable=True),
        sa.Column('sample_count', sa.Integer(), nullable=True),
        sa.Column('reviewed_count', sa.Integer(), nullable=True),
        sa.Column('pass_count', sa.Integer(), nullable=True),
        sa.Column('fail_count', sa.Integer(), nullable=True),
        sa.Column('pass_rate', sa.String(length=10), nullable=True),
        sa.Column('sample_asset_ids', sa.JSON(), nullable=True),
        sa.Column('sample_files', sa.JSON(), nullable=True),
        sa.Column('sample_decisions', sa.JSON(), nullable=True),
        sa.Column('reviewer_id', sa.UUID(), nullable=True),
        sa.Column('reviewer_name', sa.String(length=100), nullable=True),
        sa.Column('reviewer_role', sa.String(length=50), nullable=True),
        sa.Column('status', sa.String(length=50), nullable=True),
        sa.Column('issue_messages', sa.JSON(), nullable=True),
        sa.Column('reviewed_at', sa.DateTime(), nullable=True),
        sa.Column('decision', sa.String(length=20), nullable=True),
        sa.Column('reject_reason', sa.Text(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=True),
        sa.Column('updated_at', sa.DateTime(), nullable=True),
        sa.Column('deleted_at', sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(['batch_id'], ['import_batches.id']),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('record_no')
    )
    op.create_index('idx_review_records_batch_id', 'review_records', ['batch_id'])
    op.create_index('idx_review_records_reviewer_id', 'review_records', ['reviewer_id'])
    op.create_index('idx_review_records_reviewed_at', 'review_records', ['reviewed_at'])

    # dataset_versions table
    op.create_table('dataset_versions',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('version_no', sa.String(length=50), nullable=False),
        sa.Column('name', sa.String(length=200), nullable=False),
        sa.Column('version', sa.String(length=50), nullable=False),
        sa.Column('status', sa.String(length=50), nullable=True),
        sa.Column('image_count', sa.Integer(), nullable=True),
        sa.Column('object_count', sa.Integer(), nullable=True),
        sa.Column('batch_count', sa.Integer(), nullable=True),
        sa.Column('split_enabled', sa.Boolean(), nullable=True),
        sa.Column('split_counts', sa.JSON(), nullable=True),
        sa.Column('manifest', sa.JSON(), nullable=False),
        sa.Column('creator_id', sa.UUID(), nullable=True),
        sa.Column('creator_name', sa.String(length=100), nullable=True),
        sa.Column('frozen_at', sa.DateTime(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=True),
        sa.Column('updated_at', sa.DateTime(), nullable=True),
        sa.Column('deleted_at', sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('version_no')
    )
    op.create_index('idx_dataset_versions_status', 'dataset_versions', ['status'])
    op.create_index('idx_dataset_versions_created_at', 'dataset_versions', ['created_at'])

    # export_tasks table
    op.create_table('export_tasks',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('task_no', sa.String(length=50), nullable=False),
        sa.Column('dataset_version_id', sa.UUID(), nullable=True),
        sa.Column('dataset_version_name', sa.String(length=200), nullable=True),
        sa.Column('export_type', sa.String(length=50), nullable=True),
        sa.Column('file_name', sa.String(length=255), nullable=True),
        sa.Column('file_key', sa.String(length=500), nullable=True),
        sa.Column('file_size', sa.BigInteger(), nullable=True),
        sa.Column('asset_count', sa.Integer(), nullable=True),
        sa.Column('object_count', sa.Integer(), nullable=True),
        sa.Column('split_enabled', sa.Boolean(), nullable=True),
        sa.Column('export_structure', sa.String(length=50), nullable=True),
        sa.Column('split_counts', sa.JSON(), nullable=True),
        sa.Column('export_unit', sa.String(length=200), nullable=True),
        sa.Column('exporter_id', sa.UUID(), nullable=True),
        sa.Column('exporter_name', sa.String(length=100), nullable=True),
        sa.Column('export_time', sa.DateTime(), nullable=True),
        sa.Column('status', sa.String(length=50), nullable=True),
        sa.Column('error_message', sa.Text(), nullable=True),
        sa.Column('filters', sa.JSON(), nullable=True),
        sa.Column('data_preview', sa.JSON(), nullable=True),
        sa.Column('completed_at', sa.DateTime(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=True),
        sa.Column('updated_at', sa.DateTime(), nullable=True),
        sa.Column('deleted_at', sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(['dataset_version_id'], ['dataset_versions.id']),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('task_no')
    )
    op.create_index('idx_export_tasks_status', 'export_tasks', ['status'])
    op.create_index('idx_export_tasks_dataset_version_id', 'export_tasks', ['dataset_version_id'])
    op.create_index('idx_export_tasks_export_time', 'export_tasks', ['export_time'])


def downgrade() -> None:
    op.drop_table('export_tasks')
    op.drop_table('dataset_versions')
    op.drop_table('review_records')
    op.drop_table('annotations')
    op.drop_table('assets')
    op.drop_table('pending_annotations')
    op.drop_table('pending_assets')
    op.drop_table('import_batches')
    op.drop_table('users')
    op.drop_table('units')