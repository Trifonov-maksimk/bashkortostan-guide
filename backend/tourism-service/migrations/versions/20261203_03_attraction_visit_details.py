"""Add structured visitor details to attractions.

Revision ID: 20261203_03
Revises: 20261203_02
Create Date: 2026-12-03
"""

from alembic import op
import sqlalchemy as sa


revision = "20261203_03"
down_revision = "20261203_02"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("attractions", sa.Column("phone", sa.String(length=200), nullable=True))
    op.add_column("attractions", sa.Column("website_url", sa.String(length=1000), nullable=True))
    op.add_column("attractions", sa.Column("social_links", sa.JSON(), nullable=True))
    op.add_column("attractions", sa.Column("public_transport", sa.String(length=500), nullable=True))
    op.add_column("attractions", sa.Column("parking_info", sa.String(length=500), nullable=True))
    op.add_column("attractions", sa.Column("access_info", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("attractions", "access_info")
    op.drop_column("attractions", "parking_info")
    op.drop_column("attractions", "public_transport")
    op.drop_column("attractions", "social_links")
    op.drop_column("attractions", "website_url")
    op.drop_column("attractions", "phone")
