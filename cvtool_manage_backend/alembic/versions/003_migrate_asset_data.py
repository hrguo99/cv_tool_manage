"""migrate asset data to asset_attributes table

Revision ID: 003
Revises: 002
Create Date: 2026-05-28

"""
from alembic import op
import sqlalchemy as sa


revision = '003'
down_revision = '002'
branch_labels = None
depends_on = None


def upgrade() -> None:
    """迁移现有 assets 数据到 asset_attributes 表"""
    # 注意：image_attributes 中存储的是中文 key：环境、天气、光照、场景
    migration_sql = """
    INSERT INTO asset_attributes (id, asset_id, environment, weather, light_condition, scene, raw_attributes, extra_attributes, created_at, updated_at)
    SELECT
        gen_random_uuid()::text,
        a.id,
        COALESCE(NULLIF(a.image_attributes->>'环境', ''), ''),
        COALESCE(NULLIF(a.image_attributes->>'天气', ''), ''),
        COALESCE(NULLIF(a.image_attributes->>'光照', ''), NULLIF(a.image_attributes->>'light', ''), ''),
        COALESCE(NULLIF(a.image_attributes->>'场景', ''), NULLIF(a.image_attributes->>'scene', ''), ''),
        a.image_attributes,
        '{}',
        a.created_at,
        a.updated_at
    FROM assets a
    WHERE a.deleted_at IS NULL
    AND a.image_attributes IS NOT NULL;
    """
    op.execute(migration_sql)


def downgrade() -> None:
    """回滚数据迁移"""
    op.execute("DELETE FROM asset_attributes WHERE asset_id IN (SELECT id FROM assets WHERE deleted_at IS NULL);")