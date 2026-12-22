"""Optional access points and time spent at an itinerary stop."""
from alembic import op
import sqlalchemy as sa

revision = "20261224_09"
down_revision = "20261223_08"
branch_labels = None
depends_on = None

POINTS = ("parking", "trailhead")


def upgrade():
    for kind in POINTS:
        for axis in ("latitude", "longitude"):
            op.add_column("attractions", sa.Column(f"{kind}_{axis}", sa.Float()))
        op.create_check_constraint(
            f"ck_{kind}_coordinates", "attractions",
            f"({kind}_latitude IS NULL AND {kind}_longitude IS NULL) OR "
            f"({kind}_latitude IS NOT NULL AND {kind}_longitude IS NOT NULL AND "
            f"{kind}_latitude BETWEEN 51.5 AND 56.6 AND {kind}_longitude BETWEEN 53 AND 60.01)",
        )
    op.add_column("route_stops", sa.Column("visit_minutes", sa.Integer()))


def downgrade():
    op.drop_column("route_stops", "visit_minutes")
    for kind in POINTS:
        op.drop_constraint(f"ck_{kind}_coordinates", "attractions", type_="check")
        for axis in ("latitude", "longitude"):
            op.drop_column("attractions", f"{kind}_{axis}")
