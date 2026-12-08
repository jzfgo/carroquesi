"""one default list per user

Revision ID: a7c2e9d41b63
Revises: 9b1e4d7c2a60
Create Date: 2026-12-08 18:00:00.000000

A partial unique index on list_members(user_id) where is_default, so a user
can never hold two default lists. See ADR-007.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "a7c2e9d41b63"
down_revision: str | Sequence[str] | None = "9b1e4d7c2a60"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_index(
        "uq_list_members_default_per_user",
        "list_members",
        ["user_id"],
        unique=True,
        sqlite_where=sa.text("is_default"),
        postgresql_where=sa.text("is_default"),
    )


def downgrade() -> None:
    op.drop_index("uq_list_members_default_per_user", table_name="list_members")
