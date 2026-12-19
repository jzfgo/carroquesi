"""add off categories to barcode_cache

Revision ID: 387c9f4f3bbf
Revises: 444f1523d136
Create Date: 2026-12-19 23:36:02.397557

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "387c9f4f3bbf"
down_revision: str | Sequence[str] | None = "444f1523d136"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("barcode_cache") as batch:
        batch.add_column(sa.Column("categories_tags", sa.JSON(none_as_null=True), nullable=True))
        batch.add_column(sa.Column("category", sa.String(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("barcode_cache") as batch:
        batch.drop_column("category")
        batch.drop_column("categories_tags")
