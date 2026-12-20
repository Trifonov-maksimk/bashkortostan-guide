"""Optional place gallery, facts and submission details."""
import sqlalchemy as sa
from alembic import op

revision = "20261219_04"
down_revision = "20261203_03"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("attractions", sa.Column("photos", sa.JSON()))
    op.add_column("attractions", sa.Column("facts", sa.JSON()))
    op.add_column("community_submissions", sa.Column("photos", sa.JSON()))
    op.add_column("community_submissions", sa.Column("extra_info", sa.Text()))


def downgrade():
    op.drop_column("community_submissions", "extra_info")
    op.drop_column("community_submissions", "photos")
    op.drop_column("attractions", "facts")
    op.drop_column("attractions", "photos")
