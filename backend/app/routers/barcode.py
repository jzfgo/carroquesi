from typing import Annotated

from fastapi import APIRouter, HTTPException, Path
from sqlalchemy.exc import IntegrityError
from sqlmodel import select

from app.db.models import BarcodeCache
from app.dependencies import CurrentSession, CurrentUser, require_member
from app.schemas.barcode import BarcodeRead
from app.schemas.items import ITEM_BRAND_MAX_LENGTH, ITEM_NAME_MAX_LENGTH
from app.services.openfoodfacts_product import OpenFoodFactsUnavailable, fetch_product
from app.services.pack_from_name import format_from_openfoodfacts, format_in_list
from app.services.store_key import store_key

router = APIRouter(tags=["barcode"])

_EAN_PATTERN = r"^\d{8}$|^\d{13}$"


def _parse_stores(raw: str | None) -> list[str]:
    if not raw:
        return []
    by_key: dict[str, str] = {}
    for s in raw.split(","):
        if s.strip():
            by_key.setdefault(store_key(s), s.strip())
    return list(by_key.values())


def _within(limit: int, text: str | None) -> str | None:
    return None if text is None or len(text) > limit else text


def _to_read(entry: BarcodeCache, list_pack: dict | None = None) -> BarcodeRead:
    return BarcodeRead(
        ean=entry.ean,
        name=_within(ITEM_NAME_MAX_LENGTH, entry.name),
        brand=_within(ITEM_BRAND_MAX_LENGTH, entry.brand),
        stores=_parse_stores(entry.stores),
        pack=format_from_openfoodfacts(entry.quantity),
        list_pack=list_pack,
    )


def get_barcode(
    ean: Annotated[str, Path(pattern=_EAN_PATTERN)],
    current_user: CurrentUser,
    session: CurrentSession,
    list_id: str | None = None,
) -> BarcodeRead:
    list_pack: dict | None = None
    if list_id is not None:
        require_member(list_id, current_user, session)
        list_pack = format_in_list(session, list_id, ean)

    cached = session.exec(select(BarcodeCache).where(BarcodeCache.ean == ean)).first()
    if cached:
        return _to_read(cached, list_pack)

    try:
        found = fetch_product(ean)
    except OpenFoodFactsUnavailable:
        raise HTTPException(status_code=503, detail="Open Food Facts unavailable") from None
    if found is None:
        if list_pack is not None:
            return BarcodeRead(ean=ean, list_pack=list_pack)
        raise HTTPException(status_code=404, detail="Product not found")

    entry = BarcodeCache(
        ean=ean,
        name=found.name,
        brand=found.brand,
        stores=found.stores,
        quantity=found.quantity,
        categories_tags=found.categories_tags,
        category=found.category,
    )
    session.add(entry)
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        cached = session.exec(select(BarcodeCache).where(BarcodeCache.ean == ean)).first()
        if cached:
            return _to_read(cached, list_pack)
        raise HTTPException(status_code=503, detail="Cache error") from None

    session.refresh(entry)
    return _to_read(entry, list_pack)


router.get(
    "/barcode/{ean}",
    response_model=BarcodeRead,
    description=(
        "Look up an EAN in Open Food Facts. When list_id is given, also returns "
        "list_pack from the latest line in that list with the same EAN, and "
        "answers 200 with name=null if only the list has a format. Answers 503 "
        "when Open Food Facts is rate-limited or unreachable."
    ),
)(get_barcode)
