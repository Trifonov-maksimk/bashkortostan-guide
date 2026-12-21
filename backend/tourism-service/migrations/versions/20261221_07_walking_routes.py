"""Use the walking profile for existing catalogue walks."""

from alembic import op
import sqlalchemy as sa

revision = "20261221_07"
down_revision = "20261221_06"
branch_labels = None
depends_on = None

WALKS = (
    "ufa-old-town", "ufa-river", "ufa-north", "sterlitamak-merchant", "sterlitamak-stage",
    "birsk", "sterlitamak-mosques", "agidel-evening", "salavat-arts", "chishmy-rail",
    "sterlitamak-rivers", "blagoveshchensk",
)


def set_mode(mode):
    routes = sa.table("routes", sa.column("slug"), sa.column("travel_mode"))
    op.execute(routes.update().where(routes.c.slug.in_(WALKS)).values(travel_mode=mode))


def upgrade():
    set_mode("pedestrian")


def downgrade():
    set_mode("auto")
