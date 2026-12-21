"""Private itineraries and transport mode for catalogue routes."""

from alembic import op
import sqlalchemy as sa

revision = "20261221_06"
down_revision = "20261219_05"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("routes", sa.Column("travel_mode", sa.String(12), nullable=False, server_default="auto"))
    op.create_table(
        "personal_routes",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("travel_mode", sa.String(12), nullable=False),
        sa.Column("stops", sa.JSON(), nullable=False),
    )
    op.create_index("ix_personal_routes_user_id", "personal_routes", ["user_id"])


def downgrade():
    op.drop_table("personal_routes")
    op.drop_column("routes", "travel_mode")
