"""Recognize the user-service schema revision already present in deployments.

Revision ID: 75cdff6eb334
Revises:
"""


revision = "75cdff6eb334"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    # The legacy schema is already present in databases stamped at this revision.
    pass


def downgrade() -> None:
    # This compatibility baseline owns no schema objects.
    pass
