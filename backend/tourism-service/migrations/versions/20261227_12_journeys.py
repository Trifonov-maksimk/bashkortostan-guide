"""Private multi-day plans and their optimistic concurrency version."""
from alembic import op
import sqlalchemy as sa

revision = "20261227_12"
down_revision = "20261226_11"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "journeys",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("plan", sa.JSON(), nullable=False),
    )
    op.create_index("ix_journeys_user_id", "journeys", ["user_id"])


def downgrade():
    op.drop_table("journeys")
