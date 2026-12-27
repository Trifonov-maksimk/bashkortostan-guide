"""In-app notifications and editorial feedback."""
from alembic import op
import sqlalchemy as sa

revision = "20270101_17"
down_revision = "20261231_16"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("travel_stories", sa.Column("hidden", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.create_table(
        "notices",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("category", sa.String(24), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("link", sa.String(300), nullable=False),
        sa.Column("seen", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_notices_user_read", "notices", ["user_id", "seen", "id"])
    op.create_table(
        "notice_settings",
        sa.Column("user_id", sa.Integer(), primary_key=True, autoincrement=False),
        *(sa.Column(k, sa.Boolean(), nullable=False) for k in ("follows", "stories", "journeys", "moderation")),
    )
    op.create_table(
        "feedback",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("target", sa.Integer(), nullable=False),
        sa.Column("field", sa.String(32), nullable=False),
        sa.Column("baseline", sa.JSON(), nullable=False),
        sa.Column("proposed", sa.Text(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("note", sa.String(500)),
        sa.Column("moderator", sa.Integer()),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("resolved_at", sa.DateTime(timezone=True)),
    )
    op.create_index("ix_feedback_status", "feedback", ["status", "id"])
    op.create_index("uq_feedback_open", "feedback", ["user_id", "kind", "target", "field"], unique=True,
                    postgresql_where=sa.text("status = 'pending'"), sqlite_where=sa.text("status = 'pending'"))


def downgrade():
    op.drop_table("feedback")
    op.drop_table("notice_settings")
    op.drop_table("notices")
    op.drop_column("travel_stories", "hidden")
