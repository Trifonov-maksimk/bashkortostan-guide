"""Store each user's preferred navigation app."""

from alembic import op
import sqlalchemy as sa

revision = "20261222_07"
down_revision = "20261219_06"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("preferred_navigator", sa.String(16), nullable=True))


def downgrade():
    op.drop_column("users", "preferred_navigator")
