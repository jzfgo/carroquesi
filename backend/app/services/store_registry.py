from collections.abc import Iterable

from sqlmodel import Session, col, select

from app.db.models import ListItem, ListStore
from app.services.store_key import store_key


def ensure_stores(session: Session, list_id: str, names: Iterable[str]) -> None:
    wanted: dict[str, str] = {}
    for name in names:
        if name and name.strip():
            wanted.setdefault(store_key(name), name.strip())
    if not wanted:
        return
    existing = set(
        session.exec(select(ListStore.store_key).where(ListStore.list_id == list_id)).all()
    )
    for key, display in wanted.items():
        if key not in existing:
            session.add(ListStore(list_id=list_id, store_key=key, display_name=display))


def backfill_list_stores(session: Session) -> None:
    counts: dict[tuple[str, str], dict[str, int]] = {}
    order: dict[tuple[str, str], dict[str, int]] = {}
    items = session.exec(
        select(col(ListItem.list_id), col(ListItem.stores), col(ListItem.price_store)).order_by(
            col(ListItem.created_at)
        )
    ).all()
    seq = 0
    for list_id, stores, price_store in items:
        for raw in [*stores, *([price_store] if price_store else [])]:
            raw = raw.strip()
            if not raw:
                continue
            group = (list_id, store_key(raw))
            counts.setdefault(group, {})
            order.setdefault(group, {})
            counts[group][raw] = counts[group].get(raw, 0) + 1
            if raw not in order[group]:
                order[group][raw] = seq
                seq += 1

    existing = {
        (list_id, key)
        for list_id, key in session.exec(
            select(col(ListStore.list_id), col(ListStore.store_key))
        ).all()
    }
    for (list_id, key), variants in counts.items():
        if (list_id, key) in existing:
            continue
        display = max(variants, key=lambda v: (variants[v], -order[(list_id, key)][v]))
        session.add(ListStore(list_id=list_id, store_key=key, display_name=display))
