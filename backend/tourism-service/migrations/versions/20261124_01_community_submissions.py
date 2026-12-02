"""Add user comments and place suggestions for moderation.

Revision ID: 20261124_01
Revises: 6da22faea9e2
Create Date: 2026-11-24
"""

from alembic import op
import sqlalchemy as sa


revision = "20261124_01"
down_revision = "6da22faea9e2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "community_submissions",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(length=32), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("attraction_id", sa.Integer(), nullable=True),
        sa.Column("name", sa.String(length=200), nullable=True),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("category_id", sa.Integer(), nullable=True),
        sa.Column("region_id", sa.Integer(), nullable=True),
        sa.Column("latitude", sa.Float(), nullable=True),
        sa.Column("longitude", sa.Float(), nullable=True),
        sa.Column("admin_note", sa.String(length=500), nullable=True),
        sa.Column("moderated_by_user_id", sa.Integer(), nullable=True),
        sa.Column("moderated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["attraction_id"], ["attractions.id"]),
        sa.ForeignKeyConstraint(["category_id"], ["categories.id"]),
        sa.ForeignKeyConstraint(["region_id"], ["regions.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_community_submissions_kind", "community_submissions", ["kind"]
    )
    op.create_index(
        "ix_community_submissions_status", "community_submissions", ["status"]
    )
    op.create_index(
        "ix_community_submissions_user_id", "community_submissions", ["user_id"]
    )


def downgrade() -> None:
    op.drop_index("ix_community_submissions_user_id", table_name="community_submissions")
    op.drop_index("ix_community_submissions_status", table_name="community_submissions")
    op.drop_index("ix_community_submissions_kind", table_name="community_submissions")
    op.drop_table("community_submissions")
