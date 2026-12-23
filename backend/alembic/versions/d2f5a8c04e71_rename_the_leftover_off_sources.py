"""rename the leftover off sources

Revision ID: d2f5a8c04e71
Revises: c4a7e19d5b83
Create Date: 2026-12-23 13:00:00.000000

`0c569391b5cf` ran while the previous revision still served, and that
revision kept writing `off`. This runs the same rename once more.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "d2f5a8c04e71"
down_revision: str | Sequence[str] | None = "c4a7e19d5b83"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

COLUMNS = [
    ("list_items", "pack_source"),
    ("list_items", "pack_container_source"),
    ("list_products", "category_source"),
]


def upgrade() -> None:
    for table, column in COLUMNS:
        target = sa.table(table, sa.column(column, sa.String()))
        op.execute(
            target.update().where(target.c[column] == "off").values({column: "openfoodfacts"})
        )


def downgrade() -> None:
    pass
