from typing import Annotated

import httpx
from fastapi import APIRouter, HTTPException, Path
from sqlalchemy.exc import IntegrityError
from sqlmodel import select

from app.core.http import HEADERS as _OFF_HEADERS
from app.db.models import BarcodeCache
from app.dependencies import CurrentSession, CurrentUser, require_member
from app.schemas.barcode import BarcodeRead
from app.services.pack_from_name import format_from_off, format_in_list
from app.services.store_key import store_key

router = APIRouter(tags=["barcode"])

_EAN_PATTERN = r"^\d{8}$|^\d{13}$"

_FOUND_STATUSES = ("success", 1)

_SISTER_SITES = [
    "https://es.openfoodfacts.org/api/v2/product/{ean}.json",
    "https://es.openbeautyfacts.org/api/v2/product/{ean}.json",
    "https://es.openproductsfacts.org/api/v2/product/{ean}.json",
    "https://es.openpetfoodfacts.org/api/v2/product/{ean}.json",
]


def _parse_stores(raw: str | None) -> list[str]:
    if not raw:
        return []
    by_key: dict[str, str] = {}
    for s in raw.split(","):
        if s.strip():
            by_key.setdefault(store_key(s), s.strip())
    return list(by_key.values())


def _to_read(entry: BarcodeCache, list_pack: dict | None = None) -> BarcodeRead:
    return BarcodeRead(
        ean=entry.ean,
        name=entry.name,
        brand=entry.brand,
        stores=_parse_stores(entry.stores),
        pack=format_from_off(entry.quantity),
        list_pack=list_pack,
    )


def _fetch_product(ean: str) -> tuple[str, str | None, str | None, str | None] | None:
    for url_template in _SISTER_SITES:
        try:
            resp = httpx.get(url_template.format(ean=ean), headers=_OFF_HEADERS, timeout=5.0)
            data = resp.json()
        except Exception:
            continue

        if data.get("status") not in _FOUND_STATUSES or "product" not in data:
            continue

        product = data["product"]
        name = (
            product.get("product_name_es")
            or product.get("product_name")
            or product.get("generic_name_es")
            or product.get("generic_name")
            or ""
        )
        if not name:
            continue

        brands_raw = product.get("brands") or ""
        brand = brands_raw.split(",")[0].strip() or None
        stores = product.get("stores") or None
        quantity = product.get("quantity") or None
        return name, brand, stores, quantity

    return None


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

    result = _fetch_product(ean)
    if result is None:
        if list_pack is not None:
            return BarcodeRead(ean=ean, list_pack=list_pack)
        raise HTTPException(status_code=404, detail="Product not found")

    name, brand, stores, quantity = result
    entry = BarcodeCache(ean=ean, name=name, brand=brand, stores=stores, quantity=quantity)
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
        "answers 200 with name=null if only the list has a format."
    ),
)(get_barcode)
