"""add classify consent to users

Revision ID: a7c4e91b2d36
Revises: edbd0405f748
Create Date: 2026-12-21 13:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "a7c4e91b2d36"
down_revision: str | Sequence[str] | None = "edbd0405f748"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add the product-classification consent columns: nullable, NULL = never asked."""
    op.add_column("users", sa.Column("classify_consent", sa.String(), nullable=True))
    op.add_column(
        "users", sa.Column("classify_consent_at", sa.DateTime(timezone=True), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("users", "classify_consent_at")
    op.drop_column("users", "classify_consent")
