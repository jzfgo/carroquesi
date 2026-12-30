import logging
import re
from datetime import UTC, datetime, time, timedelta, tzinfo
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Response, status
from sqlalchemy import delete, func, update
from sqlmodel import Session, col, select

from app.db.models import List, ListItem, Purchase, ReceiptScan, User, pack_columns
from app.dependencies import CurrentSession, MemberDep
from app.schemas.items import ItemRead
from app.schemas.purchases import (
    PurchaseCloseBody,
    PurchaseManualBody,
    PurchasePage,
    PurchasePatchBody,
    PurchaseRead,
    PurchaseReceipt,
    PurchaseSearchResults,
    PurchaseSearchTrip,
    PurchaseSummary,
)
from app.services import trips
from app.services.article_mappings import remember_article
from app.services.client_day import ClientTimezone
from app.services.ean_inheritance import inherit_ean
from app.services.fold import fold_name, product_key
from app.services.item_read import read_item, read_items
from app.services.money import reject_bad_amount, reject_bad_price, reject_bad_reduction
from app.services.pack_from_name import (
    can_undo_from_name,
    drop_format_when_weighed,
    fill_from_name,
    undo_from_name,
)
from app.services.pending_duplicate import find_pending_duplicate
from app.services.product_category import copy_on_rename, place_from_ean
from app.services.push import notify_list_change
from app.services.quantity import line_amount
from app.services.store_key import store_key
from app.services.store_registry import ensure_stores

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/lists/{list_id}/purchases", tags=["purchases"])

_SEARCH_QUOTED = re.compile(r"([+#@|]?)(?:\"([^\"]*)\"|'([^']*)')")
_SEARCH_PH = "\x00"


def _parse_search(raw: str) -> tuple[str, str | None, list[str]]:
    placeholders: list[str] = []

    def _stash(match: re.Match) -> str:
        sigil = match.group(1)
        placeholders.append(match.group(2) if match.group(2) is not None else match.group(3))
        return f"{sigil}{_SEARCH_PH}q{len(placeholders) - 1}{_SEARCH_PH}"

    with_placeholders = _SEARCH_QUOTED.sub(_stash, raw)

    def restore(text: str) -> str:
        return re.sub(
            rf"{_SEARCH_PH}q(\d+){_SEARCH_PH}",
            lambda m: placeholders[int(m.group(1))],
            text,
        )

    name_words: list[str] = []
    brand_words: list[str] = []
    store_entries: list[list[str]] = []
    current: str | None = None
    for word in with_placeholders.split():
        sigil = word[0]
        if sigil == "@":
            store_entries.append([word[1:]])
            current = "@"
        elif sigil == "#":
            if not brand_words:
                brand_words.append(word[1:])
            current = "#"
        elif sigil == "+":
            current = "+"
        elif sigil == "|":
            continue
        elif current == "@":
            store_entries[-1].append(word)
        elif current == "#":
            brand_words.append(word)
        elif current == "+":
            continue
        else:
            name_words.append(word)

    name = restore(" ".join(name_words)).strip()
    brand = restore(" ".join(brand_words)).strip() or None
    seen: set[str] = set()
    store_keys: list[str] = []
    for parts in store_entries:
        value = restore(" ".join(parts)).strip()
        if not value:
            continue
        key = store_key(value)
        if key not in seen:
            seen.add(key)
            store_keys.append(key)
    return name, brand, store_keys


def _notify_safely(session, lst: List, actor: User, event: str, name: str) -> None:
    try:
        notify_list_change(session, lst, actor, event, name)
    except Exception:
        logger.exception("push notification failed for list %s", lst.id)


def list_purchases(
    session: CurrentSession,
    list_and_user: MemberDep,
    offset: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    include_items: bool = False,
):
    lst, _ = list_and_user
    stopped_at = func.coalesce(Purchase.closed_at, Purchase.tears_off_at)
    settled = (
        Purchase.list_id == lst.id,
        col(Purchase.closed_at).is_not(None) | (Purchase.tears_off_at <= datetime.now(UTC)),
    )
    page = list(
        session.exec(
            select(Purchase)
            .where(*settled)
            .order_by(stopped_at.desc(), col(Purchase.id).desc())
            .offset(offset)
            .limit(limit)
        ).all()
    )
    total = session.exec(select(func.count()).select_from(Purchase).where(*settled)).one()

    line_counts: dict[str, int] = {}
    scanned: set[str] = set()
    receipts: dict[str, PurchaseReceipt] = {}
    items_totals: dict[str, float] = {}
    if page:
        page_ids = [trip.id for trip in page]
        line_counts = dict(
            session.exec(
                select(ListItem.purchase_id, func.count())
                .where(col(ListItem.purchase_id).in_(page_ids))
                .group_by(ListItem.purchase_id)
            ).all()
        )
        scanned = set(
            session.exec(
                select(ReceiptScan.purchase_id)
                .where(col(ReceiptScan.purchase_id).in_(page_ids))
                .distinct()
            ).all()
        )
        stored = session.exec(
            select(
                ReceiptScan.purchase_id,
                ReceiptScan.id,
                ReceiptScan.file_content_type,
                ReceiptScan.file_pages,
            )
            .where(
                col(ReceiptScan.purchase_id).in_(page_ids),
                col(ReceiptScan.file_path).is_not(None),
            )
            .order_by(col(ReceiptScan.created_at).asc(), col(ReceiptScan.id).asc())
        ).all()
        receipts = {
            purchase_id: PurchaseReceipt(scan_id=scan_id, content_type=content_type, pages=pages)
            for purchase_id, scan_id, content_type, pages in stored
            if purchase_id is not None
        }
        acc: dict[str, float] = {}
        priced_lines = session.exec(
            select(ListItem).where(
                col(ListItem.purchase_id).in_(page_ids),
                col(ListItem.price).isnot(None),
            )
        ).all()
        for line in priced_lines:
            amount = line_amount(line.price, line.quantity, line.purchased_quantity, line.price_per)
            if amount is None or line.purchase_id is None:
                continue
            acc[line.purchase_id] = acc.get(line.purchase_id, 0.0) + amount
        items_totals = {pid: round(amount, 2) for pid, amount in acc.items()}

    lines_by_trip: dict[str, list[ItemRead]] = {}
    if include_items and page:
        rows = session.exec(
            select(ListItem)
            .where(col(ListItem.purchase_id).in_([trip.id for trip in page]))
            .order_by(col(ListItem.purchased_at).asc(), col(ListItem.created_at).asc())
        ).all()
        for line in read_items(session, rows):
            assert line.purchase_id is not None
            lines_by_trip.setdefault(line.purchase_id, []).append(line)

    return PurchasePage(
        purchases=[
            PurchaseSummary(
                **trip.model_dump(),
                line_count=line_counts.get(trip.id, 0),
                has_receipt=trip.id in scanned,
                receipt=receipts.get(trip.id),
                items_total=items_totals.get(trip.id),
                items=lines_by_trip.get(trip.id, []) if include_items else None,
            )
            for trip in page
        ],
        total=total,
    )


router.get("", response_model=PurchasePage)(list_purchases)


def search_purchases(
    session: CurrentSession,
    list_and_user: MemberDep,
    q: Annotated[str, Query(min_length=1)],
):
    lst, _ = list_and_user
    name, brand, store_keys = _parse_search(q)
    name_l = fold_name(name)
    brand_l = (fold_name(brand) or None) if brand else None
    if not name_l and brand_l is None and not store_keys:
        return PurchaseSearchResults(results=[])

    now = datetime.now(UTC)
    stopped_at = func.coalesce(Purchase.closed_at, Purchase.tears_off_at)
    trip_rows = list(
        session.exec(
            select(Purchase)
            .where(Purchase.list_id == lst.id, stopped_at <= now)
            .order_by(stopped_at.desc(), col(Purchase.id).desc())
        ).all()
    )
    if store_keys:
        trip_rows = [t for t in trip_rows if t.store and store_key(t.store) in store_keys]
    if not trip_rows:
        return PurchaseSearchResults(results=[])

    trip_ids = [t.id for t in trip_rows]
    line_counts = dict(
        session.exec(
            select(ListItem.purchase_id, func.count())
            .where(col(ListItem.purchase_id).in_(trip_ids))
            .group_by(ListItem.purchase_id)
        ).all()
    )
    rows = session.exec(
        select(ListItem)
        .where(col(ListItem.purchase_id).in_(trip_ids))
        .order_by(col(ListItem.purchased_at).asc(), col(ListItem.created_at).asc())
    ).all()
    matched: dict[str, list[ListItem]] = {}
    for item in rows:
        if name_l and name_l not in fold_name(item.name):
            continue
        if brand_l is not None and (item.brand is None or brand_l not in fold_name(item.brand)):
            continue
        assert item.purchase_id is not None
        matched.setdefault(item.purchase_id, []).append(item)

    results: list[PurchaseSearchTrip] = []
    for trip in trip_rows:
        lines = matched.get(trip.id)
        if not lines:
            continue
        read_lines = read_items(session, lines)
        summary = PurchaseSummary(
            **trip.model_dump(),
            line_count=line_counts.get(trip.id, 0),
            has_receipt=False,
            items_total=None,
        )
        results.append(PurchaseSearchTrip(trip=summary, lines=read_lines))
    return PurchaseSearchResults(results=results)


router.get("/search", response_model=PurchaseSearchResults)(search_purchases)


def get_purchase_items(
    purchase_id: str,
    session: CurrentSession,
    list_and_user: MemberDep,
):
    lst, _ = list_and_user
    trip = session.get(Purchase, purchase_id)
    if trip is None or trip.list_id != lst.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Purchase not found")
    items = session.exec(
        select(ListItem)
        .where(ListItem.purchase_id == trip.id)
        .order_by(col(ListItem.purchased_at).asc(), col(ListItem.created_at).asc())
    ).all()
    return read_items(session, items)


router.get("/{purchase_id}/items", response_model=list[ItemRead])(get_purchase_items)


def rebuy_item(
    purchase_id: str,
    item_id: str,
    response: Response,
    session: CurrentSession,
    list_and_user: MemberDep,
):
    lst, current_user = list_and_user
    trip = session.get(Purchase, purchase_id)
    if trip is None or trip.list_id != lst.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Purchase not found")

    now = datetime.now(UTC)
    if trips.is_open(trip, now):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="That item is still in the open cart; undo it instead.",
        )

    line = session.exec(
        select(ListItem).where(ListItem.id == item_id, ListItem.purchase_id == trip.id)
    ).first()
    if line is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")

    store = line.price_store or trip.store
    stores = [store] if store and store.strip() else []

    pending = ListItem(
        list_id=lst.id,
        added_by=current_user.id,
        name=line.name,
        brand=line.brand,
        ean=line.ean,
        stores=stores,
        quantity=line.purchased_quantity or line.quantity,
        pack_count=line.pack_count,
        pack_content=line.pack_content,
        pack_content_unit=line.pack_content_unit,
        pack_container=line.pack_container,
        pack_source="copied" if line.pack else None,
        pack_container_source="copied" if line.pack_container else None,
    )
    duplicate_ean = pending.ean
    inherit_ean(session, pending)
    existing = find_pending_duplicate(session, lst.id, pending.name, duplicate_ean)
    if existing is not None:
        response.status_code = status.HTTP_200_OK
        return read_item(session, existing)

    session.add(pending)
    if pending.ean:
        place_from_ean(session, pending)
    if stores:
        ensure_stores(session, lst.id, stores)
    lst.updated_at = now
    session.add(lst)
    session.commit()
    session.refresh(pending)
    _notify_safely(session, lst, current_user, "added", pending.name)
    response.status_code = status.HTTP_201_CREATED
    return read_item(session, pending)


router.post("/{purchase_id}/items/{item_id}/rebuy", response_model=ItemRead)(rebuy_item)


def close_purchase(
    body: PurchaseCloseBody,
    session: CurrentSession,
    list_and_user: MemberDep,
    client_tz: ClientTimezone,
):
    lst, current_user = list_and_user
    reject_bad_amount(body.total, "total")
    for index, line in enumerate(body.lines):
        reject_bad_price(line.price, line.price_per, f"lines[{index}]")
        reject_bad_reduction(line.price, line.reduced, line.price_before, f"lines[{index}]")
    for index, new in enumerate(body.new_items):
        reject_bad_price(new.price, new.price_per, f"new_items[{index}]")
        reject_bad_reduction(new.price, new.reduced, new.price_before, f"new_items[{index}]")

    now = datetime.now(UTC)

    dating = None
    if body.date is not None:
        if body.date > datetime.now(UTC).astimezone(client_tz).date():
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="A purchase cannot be dated in the future",
            )
        opened_at = datetime.combine(body.date, time.min, tzinfo=client_tz).astimezone(UTC)
        tears_off_at = trips.tears_off_at_for(opened_at, client_tz)
        closed_at = min(tears_off_at, now)
        dating = (opened_at, tears_off_at, closed_at)

    for line in body.lines:
        if not line.undo_pack_from_name:
            continue
        item = session.get(ListItem, line.item_id)
        if item is not None and item.list_id == lst.id and not can_undo_from_name(item):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="The format did not come from the name",
            )

    try:
        purchase = trips.close(
            session,
            lst.id,
            [line.item_id for line in body.lines],
            body.store,
            body.total,
            now,
            purchase_id=body.purchase_id,
            dating=dating,
        )
    except trips.NotInTheCart:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Some items are not in the trip being closed",
        ) from None
    except trips.NothingToClose:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="There is nothing to close",
        ) from None

    for line in body.lines:
        item = session.get(ListItem, line.item_id)
        assert item is not None
        key_before = product_key(item.name, item.brand)
        if line.price is not None:
            item.price = line.price
            item.price_per = line.price_per
            item.price_store = body.store
            item.price_reduced = line.reduced
            item.price_before = line.price_before
        else:
            item.price = None
            item.price_per = None
            item.price_store = None
            item.price_reduced = False
            item.price_before = None
        if line.quantity is not None:
            item.purchased_quantity = line.quantity
        if line.undo_pack_from_name:
            undo_from_name(item)
        if line.name is not None and line.name != item.name:
            item.name = line.name
            item.name_as_entered = None
        if line.brand is not None:
            item.brand = line.brand
        if "pack" in line.model_fields_set:
            item.change_pack(line.pack.model_dump() if line.pack else None)
        drop_format_when_weighed(item)
        session.add(item)
        copy_on_rename(session, lst.id, key_before, product_key(item.name, item.brand))
        if line.article:
            remember_article(
                session,
                list_id=lst.id,
                store=body.store,
                article=line.article,
                item_name=item.name,
                item_brand=item.brand,
                user_id=current_user.id,
                now=now,
            )

    for new in body.new_items:
        line = ListItem(
            list_id=lst.id,
            added_by=current_user.id,
            name=new.name,
            brand=new.brand,
            ean=new.ean,
            stores=[],
            quantity=None,
            purchased_quantity=new.quantity,
            price=new.price,
            price_per=new.price_per,
            price_store=body.store if new.price is not None else None,
            price_reduced=new.reduced and new.price is not None,
            price_before=new.price_before,
            purchased_at=now,
            purchase_id=purchase.id,
            **pack_columns(new.pack.model_dump() if new.pack else None),
        )
        fill_from_name(line)
        inherit_ean(session, line)
        drop_format_when_weighed(line)
        session.add(line)
        if line.ean:
            place_from_ean(session, line)
        if new.article:
            remember_article(
                session,
                list_id=lst.id,
                store=body.store,
                article=new.article,
                item_name=line.name,
                item_brand=line.brand,
                user_id=current_user.id,
                now=now,
            )

    ensure_stores(session, lst.id, [body.store])
    lst.updated_at = now
    session.add(lst)
    session.commit()
    session.refresh(purchase)
    return purchase


router.post("/close", response_model=PurchaseRead)(close_purchase)


def create_manual_purchase(
    body: PurchaseManualBody,
    session: CurrentSession,
    list_and_user: MemberDep,
    client_tz: ClientTimezone,
):
    lst, _ = list_and_user
    reject_bad_amount(body.total, "total")

    today = datetime.now(UTC).astimezone(client_tz).date()
    if body.date > today:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="A manual purchase cannot be dated in the future",
        )

    scan: ReceiptScan | None = None
    if body.scan_id is not None:
        scan = session.get(ReceiptScan, body.scan_id)
        if scan is None or scan.list_id != lst.id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Scan not found")
        if scan.purchase_id is not None or scan.applied_at is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="scan_already_linked",
            )

    store = (body.store or "").strip() or None

    opened_at = datetime.combine(body.date, time.min, tzinfo=client_tz).astimezone(UTC)
    tears_off_at = trips.tears_off_at_for(opened_at, client_tz)

    now = datetime.now(UTC)
    purchase = Purchase(
        list_id=lst.id,
        opened_at=opened_at,
        tears_off_at=tears_off_at,
        closed_at=tears_off_at,
        store=store,
        total=body.total,
    )
    session.add(purchase)
    if scan is not None:
        scan.purchase_id = purchase.id
        session.add(scan)
    if store is not None:
        ensure_stores(session, lst.id, [store])
    lst.updated_at = now
    session.add(lst)
    session.commit()
    session.refresh(purchase)
    return purchase


router.post("/manual", response_model=PurchaseRead)(create_manual_purchase)


def _as_utc(instant: datetime) -> datetime:
    return instant.replace(tzinfo=UTC) if instant.tzinfo is None else instant


def _shift_local_days(instant: datetime, days: int, tz: tzinfo) -> datetime:
    local = _as_utc(instant).astimezone(tz).replace(tzinfo=None)
    return (local + timedelta(days=days)).replace(tzinfo=tz).astimezone(UTC)


def _recorded_trip(session: Session, list_id: str, purchase_id: str, now: datetime) -> Purchase:
    trip = session.get(Purchase, purchase_id)
    if trip is None or trip.list_id != list_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Purchase not found")
    if trip.closed_at is None and _as_utc(trip.tears_off_at) > now:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Purchase is still open")
    return trip


def correct_purchase(
    purchase_id: str,
    body: PurchasePatchBody,
    session: CurrentSession,
    list_and_user: MemberDep,
    client_tz: ClientTimezone,
):
    lst, _ = list_and_user
    now = datetime.now(UTC)
    trip = _recorded_trip(session, lst.id, purchase_id, now)
    sent = body.model_fields_set
    lines = session.exec(select(ListItem).where(ListItem.purchase_id == trip.id)).all()

    if "total" in sent:
        reject_bad_amount(body.total, "total")
        if body.total is None and trip.total is not None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="A purchase total cannot be cleared",
            )
        trip.total = body.total

    if "date" in sent and body.date is not None:
        if body.date > now.astimezone(client_tz).date():
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="A purchase cannot be dated in the future",
            )
        days = (body.date - _as_utc(trip.opened_at).astimezone(client_tz).date()).days
        if days:
            trip.opened_at = min(_shift_local_days(trip.opened_at, days, client_tz), now)
            trip.tears_off_at = trips.tears_off_at_for(trip.opened_at, client_tz)
            shifted_close = _shift_local_days(trips.ends_at(trip), days, client_tz)
            trip.closed_at = min(shifted_close, trip.tears_off_at, now)
            for line in lines:
                if line.purchased_at is not None:
                    line.purchased_at = min(
                        _shift_local_days(line.purchased_at, days, client_tz), now
                    )
                    session.add(line)

    if "store" in sent:
        store = (body.store or "").strip() or None
        if store is not None and trip.store is not None:
            old_key = store_key(trip.store)
            for line in lines:
                if line.price_store is not None and store_key(line.price_store) == old_key:
                    line.price_store = store
                    session.add(line)
        if store is not None:
            ensure_stores(session, lst.id, [store])
        trip.store = store

    session.add(trip)
    lst.updated_at = now
    session.add(lst)
    session.commit()
    session.refresh(trip)
    return trip


router.patch("/{purchase_id}", response_model=PurchaseRead)(correct_purchase)


def delete_purchase(
    purchase_id: str,
    session: CurrentSession,
    list_and_user: MemberDep,
):
    lst, _ = list_and_user
    now = datetime.now(UTC)
    trip = _recorded_trip(session, lst.id, purchase_id, now)
    session.exec(
        update(ReceiptScan).where(col(ReceiptScan.purchase_id) == trip.id).values(purchase_id=None)
    )
    session.exec(delete(ListItem).where(col(ListItem.purchase_id) == trip.id))
    session.delete(trip)
    lst.updated_at = now
    session.add(lst)
    session.commit()


router.delete(
    "/{purchase_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    description=(
        "Deletes a recorded purchase and every line on it. This cannot be undone. "
        "Its receipt scans and their files are kept, linked to no purchase. "
        "The open cart answers 409."
    ),
)(delete_purchase)
