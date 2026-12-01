from collections.abc import Sequence

from sqlmodel import Session, col, select

from app.db.models import ListItem


def mark_bought_by_weight(session: Session, list_id: str, items: Sequence[ListItem]) -> None:
    rows = session.exec(
        select(ListItem.name, ListItem.brand, ListItem.ean).where(
            ListItem.list_id == list_id, col(ListItem.price_per) == "KILOGRAM"
        )
    ).all()
    eans = {ean for _, _, ean in rows if ean}
    names = {(name, brand) for name, brand, _ in rows}
    for item in items:
        by_weight = item.ean in eans if item.ean else (item.name, item.brand) in names
        object.__setattr__(item, "bought_by_weight", by_weight)
