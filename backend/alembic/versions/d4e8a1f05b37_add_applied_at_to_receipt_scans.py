"""add applied_at to receipt_scans

Revision ID: d4e8a1f05b37
Revises: 9b1e4d7c2a60
Create Date: 2026-12-08 12:00:00.000000

When a receipt apply wrote the scan's lines. A second apply of the same scan
is refused, so a retry after a lost response never creates its new lines
twice. purchase_id cannot tell: a targeted scan with no lines is linked when
it is created, before anything is applied. Nullable add, no backfill.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "d4e8a1f05b37"
down_revision: str | Sequence[str] | None = "9b1e4d7c2a60"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "receipt_scans", sa.Column("applied_at", sa.DateTime(timezone=True), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("receipt_scans", "applied_at")
