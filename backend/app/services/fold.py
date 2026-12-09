from sqlalchemy import update
from sqlmodel import Session, col, select

from app.core.fold import fold_name
from app.db.models import ListItem

__all__ = ["backfill_name_folded", "fold_name"]


def backfill_name_folded(session: Session) -> None:
    rows = session.exec(select(col(ListItem.id), col(ListItem.name))).all()
    for item_id, name in rows:
        session.exec(
            update(ListItem).where(col(ListItem.id) == item_id).values(name_folded=fold_name(name))
        )
