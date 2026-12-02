"""Add moderated review ratings.

Revision ID: 20261203_02
Revises: 20261124_01
Create Date: 2026-12-03
"""

from alembic import op
import sqlalchemy as sa


revision = "20261203_02"
down_revision = "20261124_01"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "community_submissions",
        sa.Column("rating", sa.SmallInteger(), nullable=True),
    )
    op.create_index(
        "uq_community_review_user_attraction",
        "community_submissions",
        ["user_id", "attraction_id"],
        unique=True,
        sqlite_where=sa.text("kind = 'comment' AND rating IS NOT NULL"),
        postgresql_where=sa.text("kind = 'comment' AND rating IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index(
        "uq_community_review_user_attraction",
        table_name="community_submissions",
    )
    op.drop_column("community_submissions", "rating")
