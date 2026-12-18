"""drop user_list_prefs table

Revision ID: 444f1523d136
Revises: b8e2f4a6c1d9
Create Date: 2026-12-18 13:11:52.619986

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "444f1523d136"
down_revision: str | Sequence[str] | None = "b8e2f4a6c1d9"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_index(op.f("ix_user_list_prefs_user_id"), table_name="user_list_prefs")
    op.drop_table("user_list_prefs")


def downgrade() -> None:
    op.create_table(
        "user_list_prefs",
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("user_id", sa.String(), nullable=False),
        sa.Column("list_id", sa.String(), nullable=False),
        sa.Column("board", sa.String(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["list_id"], ["lists.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "list_id"),
    )
    op.create_index(op.f("ix_user_list_prefs_user_id"), "user_list_prefs", ["user_id"])
