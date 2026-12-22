"""Add travel marks and private visit history to Tourism."""
from alembic import op
import sqlalchemy as sa

revision = "20261223_08"
down_revision = "20261221_07"
branch_labels = None
depends_on = None


def upgrade():
    for name in ("favorite", "completed"):
        op.add_column("personal_routes", sa.Column(name, sa.Boolean(), nullable=False, server_default=sa.false()))
    for table, key, target, flag in (
        ("place_marks", "attraction_id", "attractions.id", "wanted"),
        ("route_marks", "route_id", "routes.id", "completed"),
    ):
        op.create_table(
            table,
            sa.Column("user_id", sa.Integer(), primary_key=True, autoincrement=False),
            sa.Column(key, sa.Integer(), sa.ForeignKey(target), primary_key=True),
            sa.Column("favorite", sa.Boolean(), nullable=False),
            sa.Column(flag, sa.Boolean(), nullable=False),
        )
    op.create_table(
        "travel_visits",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("attraction_id", sa.Integer(), sa.ForeignKey("attractions.id"), nullable=False),
        sa.Column("visited_on", sa.Date(), nullable=False),
        sa.Column("rating", sa.SmallInteger()),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("photos", sa.JSON(), nullable=False),
        sa.UniqueConstraint("user_id", "attraction_id", "visited_on", name="uq_visit_day"),
    )


def downgrade():
    for table in ("travel_visits", "route_marks", "place_marks"):
        op.drop_table(table)
    op.drop_column("personal_routes", "completed")
    op.drop_column("personal_routes", "favorite")
