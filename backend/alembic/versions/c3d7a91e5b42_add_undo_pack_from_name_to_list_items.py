"""add undo of a format taken from the name to list_items

Revision ID: c3d7a91e5b42
Revises: a1c4e7f02b35
Create Date: 2026-12-13 16:00:00.000000

name_as_entered is the name as typed, before the parser took a format out
of it. pack_from_name_disabled marks a line whose cut was undone, so the
parser never takes a format out of its name again.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c3d7a91e5b42"
down_revision: str | Sequence[str] | None = "a1c4e7f02b35"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("list_items", sa.Column("name_as_entered", sa.String(), nullable=True))
    op.add_column(
        "list_items",
        sa.Column(
            "pack_from_name_disabled", sa.Boolean(), nullable=False, server_default=sa.text("false")
        ),
    )


def downgrade() -> None:
    op.drop_column("list_items", "pack_from_name_disabled")
    op.drop_column("list_items", "name_as_entered")
