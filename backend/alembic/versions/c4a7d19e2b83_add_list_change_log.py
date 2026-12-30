"""add list change log

Revision ID: c4a7d19e2b83
Revises: 56b86201b309
Create Date: 2026-12-30 19:40:00.000000

Every list starts its log with one row, so a client gets a cursor from its first read.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlmodel import Session

from alembic import op
from app.db.change_log import restart_change_logs

# revision identifiers, used by Alembic.
revision: str = "c4a7d19e2b83"
down_revision: str | Sequence[str] | None = "56b86201b309"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "lists", sa.Column("revision", sa.Integer(), nullable=False, server_default=sa.text("0"))
    )
    op.create_table(
        "list_changes",
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("list_id", sa.String(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(), nullable=False),
        sa.Column("entity_id", sa.String(), nullable=False),
        sa.ForeignKeyConstraint(["list_id"], ["lists.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_list_changes_list_id_revision", "list_changes", ["list_id", "revision"])
    with Session(bind=op.get_bind()) as session:
        restart_change_logs(session)
        session.commit()


def downgrade() -> None:
    op.drop_index("ix_list_changes_list_id_revision", table_name="list_changes")
    op.drop_table("list_changes")
    op.drop_column("lists", "revision")
