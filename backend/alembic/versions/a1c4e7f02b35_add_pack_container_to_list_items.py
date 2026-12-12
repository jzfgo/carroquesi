"""add pack_container to list_items

Revision ID: a1c4e7f02b35
Revises: 0e1221c52948
Create Date: 2026-12-12 22:30:00.000000

The container a line's format comes in (brik, botella, lata…). It is part of
the format, and a format may be a container alone. Existing lines have none;
the one-off backfill moves the containers still in names.
"""

from collections.abc import Sequence

import sqlalchemy as sa
import sqlmodel.sql.sqltypes

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a1c4e7f02b35"
down_revision: str | Sequence[str] | None = "0e1221c52948"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("list_items") as batch:
        batch.add_column(
            sa.Column("pack_container", sqlmodel.sql.sqltypes.AutoString(), nullable=True)
        )


def downgrade() -> None:
    with op.batch_alter_table("list_items") as batch:
        batch.drop_column("pack_container")
