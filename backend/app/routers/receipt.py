from datetime import UTC, date, datetime, time, tzinfo
from typing import Annotated

from fastapi import APIRouter, Depends, Form, HTTPException, UploadFile, status
from sqlalchemy import and_
from sqlmodel import col, select

from app.db.models import (
    List,
    ListItem,
    Purchase,
    ReceiptScan,
    User,
    pack_columns,
)
from app.dependencies import CurrentSession, MemberDep
from app.schemas.receipt import (
    ReceiptFileUrlResult,
    ReceiptPriceApplyResult,
    ReceiptPriceBatch,
    ReceiptScanRequest,
    ReceiptScanResult,
    ReceiptScanSummary,
    ReceiptScanTargetPurchase,
    ReceiptThumbUrlResult,
    ReceiptUploadUrlRequest,
    ReceiptUploadUrlResult,
)
from app.services import ai, feature_flags, receipt_storage, trips
from app.services.article_mappings import remember_article
from app.services.client_day import ClientTimezone
from app.services.ean_inheritance import inherit_ean
from app.services.money import reject_bad_amount, reject_bad_price, reject_bad_reduction
from app.services.pack_from_name import (
    drop_format_when_weighed,
    fill_from_name,
    fill_from_receipt,
)
from app.services.product_category import place_from_ean
from app.services.receipt_date import plausible_day
from app.services.receipt_mappings import learned_names, remember_receipt_name
from app.services.receipt_matcher import match_lines
from app.services.receipt_parser import (
    READABLE_CONTENT_TYPES,
    get_receipt_model,
    parse_receipt,
)
from app.services.store_key import store_key
from app.services.store_registry import ensure_stores
from app.services.trips import in_scope_predicate, open_trip_for

router = APIRouter(tags=["receipt"])


def _require_receipt_processing_allowed(session, current_user: User) -> None:
    if not feature_flags.is_enabled(current_user.id, "ai_receipt_scanning", session):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="ai_receipt_scanning feature not enabled",
        )
    if current_user.receipt_consent != "granted":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="receipt_consent_required",
        )


def _receipt_pool_predicate(now: datetime):
    return and_(
        in_scope_predicate(now),
        ~select(ReceiptScan.id).where(ReceiptScan.purchase_id == ListItem.purchase_id).exists(),
    )


def _parse_receipt_at(raw: str | None) -> datetime | None:
    if not raw:
        return None
    try:
        dt = datetime.fromisoformat(raw)
    except ValueError:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def _today(tz: tzinfo) -> date:
    return datetime.now(UTC).astimezone(tz).date()


def _plausible_receipt_at(receipt_at: datetime | None, tz: tzinfo) -> datetime | None:
    if receipt_at is None:
        return None
    local = receipt_at.astimezone(tz)
    day = plausible_day(local.date(), _today(tz))
    if day is None:
        return None
    if day == local.date():
        return receipt_at
    return local.replace(year=day.year).astimezone(UTC)


def _receipt_date_out(raw: str | None, checked: datetime | None) -> str | None:
    if raw is None or checked is None:
        return None
    if _parse_receipt_at(raw) == checked:
        return raw
    if "T" not in raw:
        return checked.date().isoformat()
    return checked.isoformat()


def _receipt_dating(
    receipt_at: datetime | None, now: datetime, tz: tzinfo
) -> tuple[datetime, datetime, datetime] | None:
    if receipt_at is None:
        return None
    local_date = receipt_at.astimezone(tz).date()
    opened = datetime.combine(local_date, time.min, tzinfo=tz).astimezone(UTC)
    tears_off = trips.tears_off_at_for(opened, tz)
    return (opened, tears_off, min(tears_off, now))


def _resolve_target_purchase(session, list_id: str, purchase_id: str, now: datetime) -> Purchase:
    trip = session.get(Purchase, purchase_id)
    if trip is None or trip.list_id != list_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Purchase not found")
    if trip.closed_at is None and trips.is_open(trip, now):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="purchase_not_closed")
    return trip


def _write_down_torn_off(session, list_id: str, trip: Purchase, store: str | None) -> None:
    if trip.closed_at is not None:
        return
    trip.closed_at = trip.tears_off_at
    if trip.store is None and store:
        trip.store = store
        ensure_stores(session, list_id, [store])
    session.add(trip)


def _infer_past_target(
    session,
    list_id: str,
    receipt_at: datetime | None,
    store: str | None,
    now: datetime,
    tz: tzinfo,
) -> Purchase | None:
    if receipt_at is None:
        return None
    local_day = receipt_at.astimezone(tz).date()
    if local_day >= now.astimezone(tz).date():
        return None
    day_start = datetime.combine(local_day, time.min, tzinfo=tz).astimezone(UTC)
    day_end = trips.tears_off_at_for(day_start, tz)
    candidates = [
        trip
        for trip in session.exec(
            select(Purchase)
            .where(
                Purchase.list_id == list_id,
                Purchase.opened_at >= day_start,
                Purchase.opened_at < day_end,
                ~select(ReceiptScan.id).where(ReceiptScan.purchase_id == Purchase.id).exists(),
            )
            .order_by(col(Purchase.opened_at))
        ).all()
        if trip.closed_at is not None or not trips.is_open(trip, now)
    ]
    if store:
        key = store_key(store)
        same_store = [t for t in candidates if t.store and store_key(t.store) == key]
        if same_store:
            return same_store[0] if len(same_store) == 1 else None
        candidates = [t for t in candidates if not t.store]
    return candidates[0] if len(candidates) == 1 else None


def _match_and_store(
    session, list_id: str, body: ReceiptScanRequest, client_tz: tzinfo, current_user: User
) -> ReceiptScanResult:
    reject_bad_amount(body.receipt_total, "receipt_total")

    receipt_at = _plausible_receipt_at(_parse_receipt_at(body.receipt_date), client_tz)

    now = datetime.now(UTC)
    target: Purchase | None = None
    inferred: Purchase | None = None
    if body.purchase_id is not None:
        target = _resolve_target_purchase(session, list_id, body.purchase_id, now)
    elif body.lines:
        inferred = _infer_past_target(session, list_id, receipt_at, body.store, now, client_tz)
    pool_target = target or inferred
    if pool_target is not None:
        candidates = list(
            session.exec(
                select(ListItem)
                .where(ListItem.list_id == list_id, ListItem.purchase_id == pool_target.id)
                .order_by(col(ListItem.updated_at).desc())
            ).all()
        )
    else:
        candidates = list(
            session.exec(
                select(ListItem)
                .outerjoin(Purchase, col(ListItem.purchase_id) == Purchase.id)
                .where(ListItem.list_id == list_id, _receipt_pool_predicate(now))
                .order_by(
                    col(ListItem.purchased_at).is_(None).desc(),
                    col(ListItem.updated_at).desc(),
                )
            ).all()
        )

    learned = learned_names(
        session,
        list_id=list_id,
        user_id=current_user.id,
        store=body.store,
        receipt_names=[line.name for line in body.lines],
    )
    matched, unmatched = match_lines(body.lines, candidates, learned)

    store = body.store
    if store is None and matched:
        stores: dict[str, str] = {}
        for m in matched:
            for item in candidates:
                if item.id == m.item_id and item.price_store:
                    stores.setdefault(store_key(item.price_store), item.price_store)
        if len(stores) == 1:
            store = next(iter(stores.values()))

    scan = ReceiptScan(
        list_id=list_id,
        scanned_by=current_user.id,
        store=store,
        receipt_at=receipt_at,
        receipt_total=body.receipt_total,
        parsed_lines=[line.model_dump() for line in body.lines],
        match_result=[m.model_dump() for m in matched],
        inference_source=body.inference_source,
        purchase_id=target.id if target is not None and not body.lines else None,
    )
    if target is not None and not body.lines:
        _write_down_torn_off(session, list_id, target, body.store)
    session.add(scan)
    session.commit()
    session.refresh(scan)

    return ReceiptScanResult(
        scan_id=scan.id,
        store=store,
        receipt_date=_receipt_date_out(body.receipt_date, receipt_at),
        receipt_total=body.receipt_total,
        matched=matched,
        unmatched=unmatched,
        target_purchase=(
            ReceiptScanTargetPurchase(
                id=inferred.id,
                store=inferred.store,
                opened_at=inferred.opened_at,
                total=inferred.total,
            )
            if inferred is not None
            else None
        ),
    )


def scan_receipt(
    list_id: str,
    body: ReceiptScanRequest,
    client_tz: ClientTimezone,
    session: CurrentSession,
    list_and_user: MemberDep,
):
    _, current_user = list_and_user
    _require_receipt_processing_allowed(session, current_user)
    return _match_and_store(session, list_id, body, client_tz, current_user)


router.post(
    "/lists/{list_id}/receipt",
    response_model=ReceiptScanResult,
    description=(
        "Matches a receipt the client already read. Kept for app versions that read"
        " receipts in the browser; new clients send the file to /receipt-scans."
    ),
)(scan_receipt)


def scan_receipt_file(
    list_id: str,
    file: UploadFile,
    client_tz: ClientTimezone,
    session: CurrentSession,
    list_and_user: MemberDep,
    model: Annotated[ai.Model | None, Depends(get_receipt_model)],
    purchase_id: Annotated[str | None, Form()] = None,
):
    _, current_user = list_and_user
    _require_receipt_processing_allowed(session, current_user)
    if model is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Receipt reading is not configured",
        )
    if file.content_type not in READABLE_CONTENT_TYPES:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Unsupported receipt content type",
        )
    data = file.file.read(receipt_storage.MAX_RECEIPT_BYTES + 1)
    if len(data) > receipt_storage.MAX_RECEIPT_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE, detail="receipt_too_large"
        )

    if purchase_id is not None:
        _resolve_target_purchase(session, list_id, purchase_id, datetime.now(UTC))

    session.commit()
    try:
        parsed = parse_receipt(model, ai.Attachment(data, file.content_type), client_tz)
    except ai.AiError as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY, detail="receipt_unreadable"
        ) from error
    parsed.purchase_id = purchase_id
    return _match_and_store(session, list_id, parsed, client_tz, current_user)


router.post(
    "/lists/{list_id}/receipt-scans",
    response_model=ReceiptScanResult,
    description=(
        "Reads a receipt photo or PDF with AI and matches its lines. Answers 502"
        " `receipt_unreadable` when the AI read fails; nothing is stored then. The file"
        " itself is not kept: upload it with /receipts/{scan_id}/upload-url."
    ),
)(scan_receipt_file)


def apply_receipt_prices(
    list_id: str,
    body: ReceiptPriceBatch,
    client_tz: ClientTimezone,
    session: CurrentSession,
    list_and_user: MemberDep,
):
    _, current_user = list_and_user

    _require_receipt_processing_allowed(session, current_user)

    reject_bad_amount(body.receipt_total, "receipt_total")
    for index, patch in enumerate(body.patches):
        reject_bad_price(patch.price, patch.price_per, f"patches[{index}]")
        reject_bad_reduction(patch.price, patch.reduced, patch.price_before, f"patches[{index}]")
    for index, new in enumerate(body.new_items):
        reject_bad_price(new.price, new.price_per, f"new_items[{index}]")
        reject_bad_reduction(new.price, new.reduced, new.price_before, f"new_items[{index}]")
    patch_ids = [patch.item_id for patch in body.patches]
    if len(patch_ids) != len(set(patch_ids)):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="duplicate_item_patch",
        )

    now = datetime.now(UTC)
    receipt_at = _parse_receipt_at(body.receipt_date)
    if receipt_at is not None and (receipt_at.astimezone(client_tz).date() > _today(client_tz)):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="A receipt cannot be dated in the future",
        )
    purchase_ts = receipt_at or now

    target: Purchase | None = None
    if body.purchase_id is not None:
        target = _resolve_target_purchase(session, list_id, body.purchase_id, now)

    scan: ReceiptScan | None = None
    if body.scan_id:
        scan = session.get(ReceiptScan, body.scan_id, with_for_update=True)
        if scan is None or scan.list_id != list_id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Scan not found")
        if scan.applied_at is not None or (
            scan.purchase_id is not None and (target is None or scan.purchase_id != target.id)
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="scan_already_linked",
            )

    open_trip: Purchase | None = trips.find_open_trip(session, list_id, now)

    def settle_trip() -> Purchase:
        nonlocal open_trip
        if open_trip is None:
            open_trip = open_trip_for(session, list_id, now, client_tz)
        return open_trip

    to_close: list[str] = []

    eligible_ids: set[str] = set()
    if target is None:
        eligible_ids = set(
            session.exec(
                select(ListItem.id)
                .outerjoin(Purchase, col(ListItem.purchase_id) == Purchase.id)
                .where(ListItem.list_id == list_id, _receipt_pool_predicate(now))
            ).all()
        )

    updated = 0
    skipped = 0
    for patch in body.patches:
        item = session.get(ListItem, patch.item_id)
        if not item or item.list_id != list_id:
            skipped += 1
            continue
        if target is not None and item.purchase_id != target.id:
            skipped += 1
            continue
        if target is None and item.id not in eligible_ids:
            skipped += 1
            continue
        if patch.reduced is not None or target is None:
            item.price_reduced = bool(patch.reduced)
            item.price_before = patch.price_before
        elif item.price_before is not None and (
            patch.price_per != item.price_per or item.price_before <= patch.price
        ):
            item.price_before = None
        item.price = patch.price
        item.price_per = patch.price_per
        if patch.store:
            item.price_store = patch.store
        if patch.quantity is not None:
            item.purchased_quantity = patch.quantity
        if "pack" in patch.model_fields_set:
            item.change_pack(patch.pack.model_dump() if patch.pack else None)
        elif patch.read_pack:
            fill_from_receipt(item, patch.read_pack.model_dump())
        drop_format_when_weighed(item)
        if target is None and item.purchased_at is None:
            item.purchased_at = purchase_ts
            item.purchase_id = settle_trip().id
            item.updated_at = now
            to_close.append(item.id)
        elif target is None and open_trip is not None and item.purchase_id == open_trip.id:
            to_close.append(item.id)
        session.add(item)
        updated += 1
        if patch.article:
            remember_article(
                session,
                list_id=list_id,
                store=patch.store or body.store or (target.store if target else None),
                article=patch.article,
                item_name=item.name,
                item_brand=item.brand,
                user_id=current_user.id,
                now=now,
            )

    created = 0
    for new in body.new_items:
        line = ListItem(
            list_id=list_id,
            added_by=current_user.id,
            name=new.name,
            brand=new.brand,
            ean=new.ean,
            stores=[new.store] if new.store else [],
            quantity=None,
            purchased_quantity=new.quantity,
            price=new.price,
            price_per=new.price_per,
            price_store=new.store,
            price_reduced=new.reduced,
            price_before=new.price_before,
            purchased_at=target.opened_at if target is not None else purchase_ts,
            purchase_id=target.id if target is not None else settle_trip().id,
            **pack_columns(new.pack.model_dump() if new.pack else None),
        )
        fill_from_name(line)
        if new.read_pack:
            fill_from_receipt(line, new.read_pack.model_dump())
        inherit_ean(session, line)
        drop_format_when_weighed(line)
        session.add(line)
        session.flush()
        if line.ean:
            place_from_ean(session, line)
        if target is None:
            to_close.append(line.id)
        created += 1
        if new.article:
            remember_article(
                session,
                list_id=list_id,
                store=new.store or body.store or (target.store if target else None),
                article=new.article,
                item_name=line.name,
                item_brand=line.brand,
                user_id=current_user.id,
                now=now,
            )

    if target is not None:
        _write_down_torn_off(session, list_id, target, body.store)

    ensure_stores(
        session,
        list_id,
        [
            *([body.store] if body.store and to_close else []),
            *(patch.store for patch in body.patches if patch.store),
            *(new.store for new in body.new_items if new.store),
        ],
    )

    for m in body.mappings:
        remember_receipt_name(
            session,
            store=m.store,
            receipt_name=m.receipt_name,
            item_name=m.item_name,
            item_brand=m.item_brand,
            user_id=current_user.id,
            now=now,
        )

    closed_trip: Purchase | None = None
    if to_close:
        closed_trip = trips.close(
            session,
            list_id,
            to_close,
            body.store,
            body.receipt_total,
            now,
            purchase_id=settle_trip().id,
            dating=_receipt_dating(receipt_at, now, client_tz),
        )

    if target is not None and body.receipt_total is not None:
        target.total = body.receipt_total
        session.add(target)

    if scan is not None:
        scan.items_updated = updated + created
        scan.applied_at = now
        if target is not None:
            scan.purchase_id = target.id
        elif closed_trip is not None:
            scan.purchase_id = closed_trip.id
        session.add(scan)

    lst = session.get(List, list_id)
    if lst:
        lst.updated_at = now
        session.add(lst)

    session.commit()

    return {"items_updated": updated, "items_created": created, "items_skipped": skipped}


router.post("/lists/{list_id}/receipt-prices", response_model=ReceiptPriceApplyResult)(
    apply_receipt_prices
)


def create_receipt_upload_url(
    list_id: str,
    scan_id: str,
    body: ReceiptUploadUrlRequest,
    session: CurrentSession,
    list_and_user: MemberDep,
):
    _, current_user = list_and_user
    _require_receipt_processing_allowed(session, current_user)

    if not receipt_storage.is_configured():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Receipt storage is not configured",
        )

    scan = session.get(ReceiptScan, scan_id)
    if scan is None or scan.list_id != list_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Scan not found")

    if body.content_type not in receipt_storage.ALLOWED_CONTENT_TYPES:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Unsupported receipt content type",
        )

    path, url = receipt_storage.generate_upload_url(
        list_id, scan_id, body.content_type, max_bytes=receipt_storage.MAX_RECEIPT_BYTES
    )
    scan.file_path = path
    scan.file_content_type = body.content_type
    scan.file_pages = body.pages if body.content_type == "application/pdf" else None
    session.add(scan)
    session.commit()

    return ReceiptUploadUrlResult(
        upload_url=url,
        expires_in=int(receipt_storage.UPLOAD_URL_EXPIRY.total_seconds()),
    )


router.post(
    "/lists/{list_id}/receipts/{scan_id}/upload-url",
    response_model=ReceiptUploadUrlResult,
)(create_receipt_upload_url)


def get_receipt_file_url(
    list_id: str,
    scan_id: str,
    session: CurrentSession,
    list_and_user: MemberDep,
):
    if not receipt_storage.is_configured():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Receipt storage is not configured",
        )

    scan = session.get(ReceiptScan, scan_id)
    if (
        scan is None
        or scan.list_id != list_id
        or scan.file_path is None
        or scan.file_content_type is None
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Receipt file not found")

    return ReceiptFileUrlResult(
        url=receipt_storage.generate_download_url(scan.file_path),
        content_type=scan.file_content_type,
        pages=scan.file_pages,
    )


router.get(
    "/lists/{list_id}/receipts/{scan_id}/file-url",
    response_model=ReceiptFileUrlResult,
)(get_receipt_file_url)


def get_receipt_thumb_url(
    list_id: str,
    scan_id: str,
    session: CurrentSession,
    list_and_user: MemberDep,
):
    if not receipt_storage.is_configured():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Receipt storage is not configured",
        )

    scan = session.get(ReceiptScan, scan_id)
    if scan is None or scan.list_id != list_id or scan.file_path is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Receipt file not found")
    if scan.file_content_type == "application/pdf":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Receipt thumbnail unavailable"
        )

    url = receipt_storage.thumbnail_download_url(list_id, scan_id, scan.file_path)
    if url is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Receipt thumbnail unavailable"
        )
    return ReceiptThumbUrlResult(url=url)


router.get(
    "/lists/{list_id}/receipts/{scan_id}/thumb-url",
    response_model=ReceiptThumbUrlResult,
)(get_receipt_thumb_url)


def list_purchase_receipt_scans(
    list_id: str,
    purchase_id: str,
    session: CurrentSession,
    list_and_user: MemberDep,
):
    lst, _ = list_and_user
    trip = session.get(Purchase, purchase_id)
    if trip is None or trip.list_id != lst.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Purchase not found")

    scans = session.exec(
        select(ReceiptScan)
        .where(ReceiptScan.purchase_id == purchase_id)
        .order_by(col(ReceiptScan.created_at).asc())
    ).all()
    return [
        ReceiptScanSummary(
            id=scan.id,
            store=scan.store,
            receipt_at=scan.receipt_at,
            receipt_total=scan.receipt_total,
            has_file=scan.file_path is not None,
            file_content_type=scan.file_content_type,
            file_pages=scan.file_pages,
            created_at=scan.created_at,
        )
        for scan in scans
    ]


router.get(
    "/lists/{list_id}/purchases/{purchase_id}/receipt-scans",
    response_model=list[ReceiptScanSummary],
)(list_purchase_receipt_scans)
