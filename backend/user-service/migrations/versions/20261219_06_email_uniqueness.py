"""Keep the unique email index, remove only the redundant baseline constraint."""
from alembic import op
import sqlalchemy as sa

revision = "20261219_06"
down_revision = "20261205_05"
branch_labels = None
depends_on = None


def upgrade():
    inspector = sa.inspect(op.get_bind())
    indexed = any(
        item["name"] == "ix_users_email"
        and item["unique"] and item["column_names"] == ["email"]
        and not item.get("duplicates_constraint")
        and not item.get("dialect_options", {}).get("postgresql_where")
        for item in inspector.get_indexes("users")
    )
    if indexed:
        for constraint in inspector.get_unique_constraints("users"):
            if constraint["name"] == "users_email_key" and constraint["column_names"] == ["email"]:
                op.drop_constraint("users_email_key", "users", type_="unique")


def downgrade():
    # Both historical schemas accepted the unique index alone. Preserve uniqueness.
    pass
