"""Private journey progress with optimistic synchronization."""
from alembic import op
import sqlalchemy as sa

revision = "20261231_16"
down_revision = "20261230_15"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "journey_progress",
        sa.Column("journey_id", sa.Integer(), sa.ForeignKey("journeys.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("user_id", sa.Integer(), primary_key=True),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("state", sa.JSON(), nullable=False),
        sa.Column("mutation", sa.String(36), nullable=False),
    )


def downgrade():
    op.drop_table("journey_progress")
