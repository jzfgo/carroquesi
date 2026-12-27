from collections import Counter

from fastapi import APIRouter, HTTPException
from sqlalchemy import func, or_
from sqlmodel import Session, col, select

from app.db.models import ListItem, Purchase
from app.dependencies import CurrentSession, MemberDep
from app.schemas.prices import PriceHistoryEntry, PriceHistoryResponse
from app.services.fold import product_key
from app.services.product_category import category_products
from app.services.store_key import store_key

router = APIRouter(prefix="/lists/{list_id}/items/{item_id}/prices", tags=["prices"])


def _get_item_or_404(session: Session, item_id: str, list_id: str) -> ListItem:
    item = session.exec(
        select(ListItem).where(ListItem.id == item_id, ListItem.list_id == list_id)
    ).first()
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    return item


def get_price_history(
    list_id: str,
    item_id: str,
    session: CurrentSession,
    _: MemberDep,
):
    item = _get_item_or_404(session, item_id, list_id)
    own = product_key(item.name, item.brand)
    category, products = category_products(session, list_id, own)
    entries = [
        PriceHistoryEntry(
            item_id=i.id,
            name=i.name,
            brand=i.brand,
            own=product_key(i.name, i.brand) == own,
            amount=i.price,
            price_per=i.price_per,
            store=i.price_store if i.price_store is not None else purchase_store,
            purchased_at=i.purchased_at,
            quantity=i.quantity,
            is_sin_precio=i.purchase_id is not None and i.price is None,
            reduced=i.price_reduced,
            price_before=i.price_before,
            pack=i.pack,
        )
        for i, purchase_store in _product_rows(session, list_id, products)
    ]
    entries.sort(key=lambda e: (e.purchased_at is None, e.purchased_at or ""))
    return PriceHistoryResponse(
        entries=entries, category=category, store_order=_store_order(session, list_id)
    )


router.get("", response_model=PriceHistoryResponse)(get_price_history)


_SURFACED = or_(col(ListItem.price).isnot(None), col(ListItem.purchase_id).isnot(None))


def _product_rows(session: Session, list_id: str, products: set[tuple[str, str]]) -> list:
    rows = session.exec(
        select(ListItem, Purchase.store)
        .outerjoin(Purchase, col(ListItem.purchase_id) == Purchase.id)
        .where(
            ListItem.list_id == list_id,
            col(ListItem.name_folded).in_({name for name, _ in products}),
            _SURFACED,
        )
    ).all()
    return [(row, store) for row, store in rows if product_key(row.name, row.brand) in products]


def _store_order(session: Session, list_id: str) -> list[str]:
    store = func.coalesce(ListItem.price_store, Purchase.store)
    rows = session.exec(
        select(store, func.count())
        .select_from(ListItem)
        .outerjoin(Purchase, col(ListItem.purchase_id) == Purchase.id)
        .where(ListItem.list_id == list_id, _SURFACED, store.isnot(None))
        .group_by(store)
    ).all()
    counts: Counter[str] = Counter()
    for name, count in rows:
        if key := store_key(name):
            counts[key] += count
    return sorted(counts, key=lambda key: (-counts[key], key))
