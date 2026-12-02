"""Add persistent administrator roles.

Revision ID: 20261202_04
Revises: 20261125_03
Create Date: 2026-12-02
"""

from alembic import op
import sqlalchemy as sa


revision = "20261202_04"
down_revision = "20261125_03"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("is_admin", sa.Boolean(), server_default=sa.false(), nullable=False),
    )


def downgrade() -> None:
    op.drop_column("users", "is_admin")
