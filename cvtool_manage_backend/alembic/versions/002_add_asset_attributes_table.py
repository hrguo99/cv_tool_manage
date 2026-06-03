"""add asset_attributes table

Revision ID: 002
Revises: 001
Create Date: 2026-05-28

"""
from alembic import op
import sqlalchemy as sa


revision = '002'
down_revision = '001'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('asset_attributes',
        sa.Column('id', sa.String(length=36), primary_key=True),
        sa.Column('asset_id', sa.String(length=36), nullable=False),
        sa.Column('environment', sa.String(length=100), default=''),
        sa.Column('weather', sa.String(length=100), default=''),
        sa.Column('light_condition', sa.String(length=100), default=''),
        sa.Column('scene', sa.String(length=100), default=''),
        sa.Column('raw_attributes', sa.JSON(), default={}),
        sa.Column('extra_attributes', sa.JSON(), default={}),
        sa.Column('created_at', sa.DateTime(), nullable=True),
        sa.Column('updated_at', sa.DateTime(), nullable=True),
        sa.Column('deleted_at', sa.DateTime(), nullable=True),
    )
    op.create_index('idx_asset_attrs_asset_id', 'asset_attributes', ['asset_id'])
    op.create_index('idx_asset_attrs_environment', 'asset_attributes', ['environment'])
    op.create_index('idx_asset_attrs_weather', 'asset_attributes', ['weather'])
    op.create_index('idx_asset_attrs_light_condition', 'asset_attributes', ['light_condition'])
    op.create_index('idx_asset_attrs_scene', 'asset_attributes', ['scene'])


def downgrade() -> None:
    op.drop_index('idx_asset_attrs_scene', 'asset_attributes')
    op.drop_index('idx_asset_attrs_light_condition', 'asset_attributes')
    op.drop_index('idx_asset_attrs_weather', 'asset_attributes')
    op.drop_index('idx_asset_attrs_environment', 'asset_attributes')
    op.drop_index('idx_asset_attrs_asset_id', 'asset_attributes')
    op.drop_table('asset_attributes')