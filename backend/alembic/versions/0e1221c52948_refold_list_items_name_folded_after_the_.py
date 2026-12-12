"""refold list_items name_folded after the old revision

Revision ID: 0e1221c52948
Revises: 13074649b3f4
Create Date: 2026-12-09 21:16:36.001224
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0e1221c52948"
down_revision: str | Sequence[str] | None = "13074649b3f4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    from sqlmodel import Session

    from app.services.fold import backfill_name_folded

    with Session(bind=op.get_bind()) as session:
        backfill_name_folded(session)
        session.commit()


def downgrade() -> None:
    pass
