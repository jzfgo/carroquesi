from collections import Counter
from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import func, or_
from sqlmodel import Session, col, select

from app.db.models import ListItem, Purchase
from app.dependencies import CurrentSession, CurrentUser, MemberDep
from app.schemas.prices import (
    PriceCreate,
    PriceEntry,
    PriceHistoryEntry,
    PriceHistoryResponse,
)
from app.services import trips
from app.services.fold import product_key
from app.services.pack_from_name import drop_format_when_weighed
from app.services.product_category import category_products
from app.services.store_key import store_key
from app.services.store_registry import ensure_stores

router = APIRouter(prefix="/lists/{list_id}/items/{item_id}/prices", tags=["prices"])


def _get_item_or_404(session: Session, item_id: str, list_id: str) -> ListItem:
    item = session.exec(
        select(ListItem).where(ListItem.id == item_id, ListItem.list_id == list_id)
    ).first()
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    return item


def _write_price(item: ListItem, price_in: PriceCreate, session: Session) -> PriceEntry:
    item.price = price_in.amount
    item.price_per = price_in.price_per
    item.price_store = price_in.store
    item.price_reduced = False
    item.price_before = None
    drop_format_when_weighed(item)
    session.add(item)
    if price_in.store:
        ensure_stores(session, item.list_id, [price_in.store])
    session.commit()
    session.refresh(item)
    return PriceEntry(amount=item.price, price_per=item.price_per, store=item.price_store)


def create_price(
    list_id: str,
    item_id: str,
    price_in: PriceCreate,
    session: CurrentSession,
    current_user: CurrentUser,
    _: MemberDep,
):
    item = _get_item_or_404(session, item_id, list_id)
    if item.price is not None:
        raise HTTPException(
            status_code=409, detail="Item already has a price; use PATCH to update it"
        )
    return _write_price(item, price_in, session)


router.post("", response_model=PriceEntry, status_code=status.HTTP_201_CREATED)(create_price)


def update_price(
    list_id: str,
    item_id: str,
    price_in: PriceCreate,
    session: CurrentSession,
    current_user: CurrentUser,
    _: MemberDep,
):
    item = _get_item_or_404(session, item_id, list_id)
    if item.price is None:
        raise HTTPException(status_code=404, detail="Item has no price yet; use POST to set it")
    return _write_price(item, price_in, session)


router.patch("", response_model=PriceEntry)(update_price)


def delete_price(
    list_id: str,
    item_id: str,
    session: CurrentSession,
    current_user: CurrentUser,
    _: MemberDep,
):
    item = _get_item_or_404(session, item_id, list_id)
    if item.price is None:
        raise HTTPException(status_code=404, detail="Item has no price to delete")
    if item.purchased_at is not None:
        now = datetime.now(UTC)
        trip = session.get(Purchase, item.purchase_id) if item.purchase_id else None
        if trip is None or not trips.is_open(trip, now):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Cannot delete the price of an item from a closed trip",
            )
    item.price = None
    item.price_per = None
    item.price_store = None
    item.price_reduced = False
    item.price_before = None
    session.add(item)
    session.commit()


router.delete("", status_code=status.HTTP_204_NO_CONTENT)(delete_price)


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
