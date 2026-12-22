"""Add the regional event calendar to Tourism."""
from alembic import op
import sqlalchemy as sa

revision = "20261226_11"
down_revision = "20261225_10"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "events",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("import_key", sa.String(100), unique=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("category", sa.String(24), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("venue", sa.String(300), nullable=False),
        sa.Column("region_id", sa.Integer(), sa.ForeignKey("regions.id"), nullable=False),
        sa.Column("attraction_id", sa.Integer(), sa.ForeignKey("attractions.id")),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("end_date", sa.Date(), nullable=False),
        sa.Column("start_time", sa.Time()),
        sa.Column("closed_days", sa.JSON(), nullable=False),
        sa.Column("price", sa.String(150)),
        sa.Column("source", sa.String(1000), nullable=False),
        sa.Column("checked", sa.Date(), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.CheckConstraint("end_date >= start_date", name="ck_event_dates"),
    )
    op.create_index("ix_events_end_date", "events", ["end_date"])


def downgrade():
    op.drop_table("events")
