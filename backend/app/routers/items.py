import logging
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import case, nulls_last
from sqlmodel import Session, col, select

from app.db.models import (
    List,
    ListItem,
    Purchase,
    User,
    pack_columns,
)
from app.dependencies import CurrentSession, MemberDep, MemberOrDefaultDep
from app.schemas.items import ItemCreate, ItemRead, ItemUpdate
from app.services import trips
from app.services.client_day import ClientTimezone
from app.services.ean_inheritance import inherit_ean
from app.services.fold import product_key
from app.services.item_read import read_item, read_items
from app.services.money import reject_bad_amount
from app.services.pack_from_name import (
    drop_format_when_weighed,
    fill_from_name,
    format_from_ean,
    undo_from_name,
)
from app.services.pending_duplicate import find_pending_duplicate
from app.services.product_category import (
    copy_on_rename,
    place_from_ean,
    place_typed,
    vocabulary,
)
from app.services.push import notify_list_change
from app.services.store_registry import ensure_stores

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/lists/{list_id}/items", tags=["items"])

UNPURCHASE_GRACE = timedelta(minutes=15)
_FORMAT_FIELDS = frozenset({"pack", "pack_source", "ean"})
_LINE_FIELDS = _FORMAT_FIELDS | {
    "name",
    "brand",
    "quantity",
    "stores",
    "undo_pack_from_name",
    "price",
    "price_per",
}


def _bump(lst: List, session: Session) -> None:
    lst.updated_at = datetime.now(UTC)
    session.add(lst)


def _purchase_is_open(session: Session, item: ListItem, now: datetime) -> bool:
    trip = session.get(Purchase, item.purchase_id) if item.purchase_id else None
    return trip is not None and trips.is_open(trip, now)


def _change_price(item: ListItem, price: float | None, price_per: str | None) -> None:
    if (price, price_per) == (item.price, item.price_per):
        return
    item.price = price
    item.price_per = price_per
    item.price_reduced = False
    item.price_before = None
    if price is None:
        item.price_store = None


def _notify_safely(session: Session, lst: List, actor: User, event: str, name: str) -> None:
    try:
        notify_list_change(session, lst, actor, event, name)
    except Exception:
        logger.exception("push notification failed for list %s", lst.id)


def get_items(
    list_id: str,
    list_and_user: MemberOrDefaultDep,
    session: CurrentSession,
):
    lst, _ = list_and_user
    purchased_group = case((col(ListItem.purchased_at).is_(None), 0), else_=1)
    query = (
        select(ListItem)
        .where(ListItem.list_id == lst.id)
        .order_by(
            purchased_group,
            nulls_last(col(ListItem.purchased_at).desc()),
            col(ListItem.created_at).asc(),
        )
    )
    return read_items(session, session.exec(query).all())


router.get("", response_model=list[ItemRead])(get_items)


def add_item(
    body: ItemCreate,
    list_and_user: MemberOrDefaultDep,
    session: CurrentSession,
):
    lst, current_user = list_and_user
    reject_bad_amount(body.price, "price")
    item = ListItem(
        list_id=lst.id,
        added_by=current_user.id,
        **body.model_dump(exclude={"pack"}),
        **pack_columns(body.pack.model_dump() if body.pack else None),
    )
    if body.ean:
        format_from_ean(session, item, body.ean)
    fill_from_name(item)
    duplicate_ean = item.ean
    inherit_ean(session, item)
    drop_format_when_weighed(item)
    if find_pending_duplicate(session, lst.id, item.name, duplicate_ean) is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Item already in list")
    session.add(item)
    if item.ean:
        place_from_ean(session, item)
    ensure_stores(session, lst.id, body.stores)
    _bump(lst, session)
    session.commit()
    session.refresh(item)
    _notify_safely(session, lst, current_user, "added", item.name)
    return read_item(session, item)


router.post("", response_model=ItemRead, status_code=status.HTTP_201_CREATED)(add_item)


def update_item(
    item_id: str,
    body: ItemUpdate,
    list_and_user: MemberOrDefaultDep,
    session: CurrentSession,
    client_tz: ClientTimezone,
):
    lst, current_user = list_and_user
    item = session.get(ListItem, item_id)
    if item is None or item.list_id != lst.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")
    reject_bad_amount(body.price, "price")
    if body.price == 0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="price must be greater than 0",
        )
    was_purchased = item.purchased_at is not None
    key_before = product_key(item.name, item.brand)
    data = body.model_dump(exclude_unset=True)
    purchased = data.pop("purchased", None)
    picks_category = "category" in data
    category = data.pop("category", None)
    if picks_category and category not in vocabulary(session):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="unknown_category"
        )
    clears_price = "price" in data and data["price"] is None and item.price is not None
    stays_purchased = was_purchased and purchased is not False
    if clears_price and stays_purchased and not _purchase_is_open(session, item, datetime.now(UTC)):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Cannot clear the price of an item from a closed trip",
        )
    corrected = _LINE_FIELDS if was_purchased else _FORMAT_FIELDS
    correction_only = (
        (bool(data) or picks_category) and purchased is None and data.keys() <= corrected
    )
    repeat_purchase = purchased is True and was_purchased and data.keys() <= corrected
    pack_source = data.pop("pack_source", None)
    if data.pop("undo_pack_from_name", False) and not undo_from_name(item):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The format did not come from the name",
        )
    if data.get("name", item.name) != item.name:
        item.name_as_entered = None
    new_ean = "ean" in data and data["ean"] is not None and data["ean"] != item.ean
    if "pack" in data:
        data.pop("pack")
        before = item.pack
        container_before = item.pack_container
        item.change_pack(body.pack.model_dump() if body.pack else None)
        if pack_source is not None and item.pack is not None and item.pack != before:
            item.pack_source = pack_source
            if item.pack_container != container_before:
                item.pack_container_source = pack_source if item.pack_container else None
    if "price" in data:
        price = data.pop("price")
        kept_unit = item.price_per if price is not None else None
        _change_price(item, price, data.pop("price_per", kept_unit))
    for field, value in data.items():
        setattr(item, field, value)
    if new_ean:
        format_from_ean(session, item, data["ean"])
    if "name" in data and "pack" not in body.model_fields_set:
        fill_from_name(item)
    drop_format_when_weighed(item)
    if data.get("stores"):
        ensure_stores(session, lst.id, data["stores"])
    if purchased is True and item.purchased_at is None:
        now = datetime.now(UTC)
        item.purchased_at = now
        item.purchased_by = current_user.id
        item.purchase_id = trips.open_trip_for(session, lst.id, now, client_tz).id
    elif purchased is False:
        if item.purchased_at is not None:
            now = datetime.now(UTC)
            recently_written = now - item.updated_at <= UNPURCHASE_GRACE
            if not _purchase_is_open(session, item, now) and not recently_written:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Cannot unpurchase an item from a closed trip",
                )
        item.purchased_at = None
        emptied_trip_id, item.purchase_id = item.purchase_id, None
        trips.prune_if_empty(session, emptied_trip_id)
    if not correction_only and not repeat_purchase:
        item.updated_at = datetime.now(UTC)
    session.add(item)
    copy_on_rename(session, lst.id, key_before, product_key(item.name, item.brand))
    if new_ean:
        place_from_ean(session, item)
    if category is not None:
        place_typed(session, lst.id, product_key(item.name, item.brand), category)
    _bump(lst, session)
    session.commit()
    session.refresh(item)
    if not was_purchased and item.purchased_at is not None:
        _notify_safely(session, lst, current_user, "purchased", item.name)
    return read_item(session, item)


router.patch("/{item_id}", response_model=ItemRead)(update_item)


def delete_item(
    item_id: str,
    list_and_user: MemberDep,
    session: CurrentSession,
):
    lst, _ = list_and_user
    item = session.get(ListItem, item_id)
    if item is None or item.list_id != lst.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")
    trip_id = item.purchase_id
    session.delete(item)
    trips.prune_if_empty(session, trip_id)
    _bump(lst, session)
    session.commit()


router.delete("/{item_id}", status_code=status.HTTP_204_NO_CONTENT)(delete_item)
