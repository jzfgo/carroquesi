"""rename the off source to openfoodfacts

Revision ID: 0c569391b5cf
Revises: cf85e7ffe79b
Create Date: 2026-12-22 10:00:00.000000

JAV-421: «off» read as «switched off». The source of a format, a
container or a category that came from Open Food Facts is now stored as
`openfoodfacts`.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0c569391b5cf"
down_revision: str | Sequence[str] | None = "cf85e7ffe79b"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

COLUMNS = [
    ("list_items", "pack_source"),
    ("list_items", "pack_container_source"),
    ("list_products", "category_source"),
]


def _rename(old: str, new: str) -> None:
    for table, column in COLUMNS:
        target = sa.table(table, sa.column(column, sa.String()))
        op.execute(target.update().where(target.c[column] == old).values({column: new}))


def upgrade() -> None:
    _rename("off", "openfoodfacts")


def downgrade() -> None:
    _rename("openfoodfacts", "off")
