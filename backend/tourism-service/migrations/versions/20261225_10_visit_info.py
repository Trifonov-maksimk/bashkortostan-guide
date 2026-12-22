"""Optional structured visitor information for attractions."""
from alembic import op
import sqlalchemy as sa

revision = "20261225_10"
down_revision = "20261224_09"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("attractions", sa.Column("visit_info", sa.JSON()))


def downgrade():
    op.drop_column("attractions", "visit_info")
