"""Editorial VK video library."""
from alembic import op
import sqlalchemy as sa

revision = "20261230_15"
down_revision = "20261229_14"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "videos",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("vk_id", sa.String(48), unique=True, nullable=False),
        sa.Column("title", sa.String(180), nullable=False),
        sa.Column("original", sa.String(100), nullable=False),
        sa.Column("player", sa.String(512), nullable=False),
        sa.Column("cover", sa.String(128)),
        sa.Column("duration", sa.Integer()),
        sa.Column("attraction_id", sa.Integer(), sa.ForeignKey("attractions.id")),
        sa.Column("region_id", sa.Integer(), sa.ForeignKey("regions.id")),
        sa.Column("portrait", sa.Boolean(), nullable=False),
        sa.Column("featured", sa.Boolean(), nullable=False),
        sa.Column("preview", sa.Boolean(), nullable=False),
        sa.Column("published", sa.Boolean(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
    )
    op.create_index("ix_videos_attraction_id", "videos", ["attraction_id"])


def downgrade():
    op.drop_table("videos")
