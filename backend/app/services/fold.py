from sqlalchemy import update
from sqlmodel import Session, col, select

from app.core.fold import fold_name
from app.db.models import ListItem

__all__ = ["backfill_name_folded", "fold_name"]


def backfill_name_folded(session: Session) -> None:
    rows = session.exec(
        select(col(ListItem.id), col(ListItem.name), col(ListItem.name_folded))
    ).all()
    stale = [
        {"id": item_id, "name_folded": folded}
        for item_id, name, stored in rows
        if (folded := fold_name(name)) != stored
    ]
    if stale:
        session.exec(update(ListItem), params=stale)
