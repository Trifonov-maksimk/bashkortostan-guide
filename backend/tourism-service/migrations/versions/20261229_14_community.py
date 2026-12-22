"""Opt-in traveler profiles, selected stories and private journey invitations."""
from alembic import op
import sqlalchemy as sa

revision = "20261229_14"
down_revision = "20261228_13"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "journey_access",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("journey_id", sa.Integer(), sa.ForeignKey("journeys.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.Integer()),
        sa.Column("role", sa.String(12), nullable=False),
        sa.Column("alias", sa.String(60)),
        sa.Column("token_hash", sa.String(64), unique=True),
        sa.Column("expires", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("journey_id", "user_id", name="uq_journey_member"),
    )
    op.create_index("ix_journey_access_user_id", "journey_access", ["user_id"])
    op.create_table(
        "travel_profiles",
        sa.Column("user_id", sa.Integer(), primary_key=True, autoincrement=False),
        sa.Column("slug", sa.String(32), unique=True, nullable=False),
        sa.Column("name", sa.String(60), nullable=False),
        sa.Column("about", sa.String(500), nullable=False),
        sa.Column("public", sa.Boolean(), nullable=False),
    )
    op.create_table(
        "travel_subscriptions",
        sa.Column("follower_id", sa.Integer(), primary_key=True),
        sa.Column("author_id", sa.Integer(), sa.ForeignKey("travel_profiles.user_id", ondelete="CASCADE"), primary_key=True),
    )
    op.create_table(
        "travel_stories",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("visit_id", sa.Integer(), sa.ForeignKey("travel_visits.id", ondelete="CASCADE"), unique=True, nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )


def downgrade():
    for name in ("travel_stories", "travel_subscriptions", "travel_profiles", "journey_access"):
        op.drop_table(name)
