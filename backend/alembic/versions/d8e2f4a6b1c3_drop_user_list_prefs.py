"""drop user_list_prefs

Revision ID: d8e2f4a6b1c3
Revises: c3d7a91e5b42
Create Date: 2026-12-14 12:00:00.000000

The table held only the per-member board behind a list. The 2026-12 polish
replaced the boards with one ground for every list (JAV-332), so nothing
reads or writes it any more. The downgrade restores an empty table: the
boards themselves are gone.
"""

from collections.abc import Sequence

import sqlalchemy as sa
import sqlmodel.sql.sqltypes

from alembic import op

revision: str = "d8e2f4a6b1c3"
down_revision: str | Sequence[str] | None = "c3d7a91e5b42"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_index(op.f("ix_user_list_prefs_user_id"), table_name="user_list_prefs")
    op.drop_table("user_list_prefs")


def downgrade() -> None:
    op.create_table(
        "user_list_prefs",
        sa.Column("id", sqlmodel.sql.sqltypes.AutoString(), nullable=False),
        sa.Column("user_id", sqlmodel.sql.sqltypes.AutoString(), nullable=False),
        sa.Column("list_id", sqlmodel.sql.sqltypes.AutoString(), nullable=False),
        sa.Column("board", sqlmodel.sql.sqltypes.AutoString(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["list_id"], ["lists.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "list_id"),
    )
    op.create_index(op.f("ix_user_list_prefs_user_id"), "user_list_prefs", ["user_id"])
