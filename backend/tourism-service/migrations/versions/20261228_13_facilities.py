"""Tourism infrastructure, separate from passport attractions."""
from alembic import op
import sqlalchemy as sa

revision = "20261228_13"
down_revision = "20261227_12"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "facilities",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("osm", sa.String(48), unique=True),
        sa.Column("region_id", sa.Integer(), sa.ForeignKey("regions.id"), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("name", sa.String(180)),
        sa.Column("latitude", sa.Float(), nullable=False),
        sa.Column("longitude", sa.Float(), nullable=False),
        sa.Column("address", sa.String(300)),
        sa.Column("hours", sa.String(250)),
        sa.Column("paid", sa.Boolean()),
        sa.Column("source", sa.String(1000), nullable=False),
        sa.Column("observed", sa.Date(), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
    )
    op.create_index("ix_facilities_region_id", "facilities", ["region_id"])
    op.create_index("ix_facilities_kind", "facilities", ["kind"])


def downgrade():
    op.drop_table("facilities")
