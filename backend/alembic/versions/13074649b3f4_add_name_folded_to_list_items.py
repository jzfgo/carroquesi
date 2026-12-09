"""add name_folded to list_items

Revision ID: 13074649b3f4
Revises: d4e8a1f05b37
Create Date: 2026-12-09 01:49:13.022575
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "13074649b3f4"
down_revision: str | Sequence[str] | None = "d4e8a1f05b37"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "list_items",
        sa.Column("name_folded", sa.String(), nullable=False, server_default=sa.text("''")),
    )

    from sqlmodel import Session

    from app.services.fold import backfill_name_folded

    with Session(bind=op.get_bind()) as session:
        backfill_name_folded(session)
        session.commit()

    op.create_index(
        "ix_list_items_list_id_name_folded",
        "list_items",
        ["list_id", "name_folded"],
        postgresql_ops={"name_folded": "varchar_pattern_ops"},
    )


def downgrade() -> None:
    op.drop_index("ix_list_items_list_id_name_folded", table_name="list_items")
    op.drop_column("list_items", "name_folded")
