"""index waitlist_signups.created_at

Revision ID: b8e2f4a6c1d9
Revises: c3d7a91e5b42
Create Date: 2026-12-16 00:00:00.000000
"""

from collections.abc import Sequence

from alembic import op

revision: str = "b8e2f4a6c1d9"
down_revision: str | None = "c3d7a91e5b42"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_index(
        op.f("ix_waitlist_signups_created_at"), "waitlist_signups", ["created_at"], unique=False
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_waitlist_signups_created_at"), table_name="waitlist_signups")
