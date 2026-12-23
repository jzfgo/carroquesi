from sqlmodel import Session, col, select

from app.db.models import BarcodeCache, ListItem
from app.services.fold import fold_name
from app.services.pack_from_name import format_from_ean, format_from_openfoodfacts, has_size
from app.services.quantity import UNIT_TO_BASE


def _size(count: int | None, content: float | None, unit: str | None) -> tuple | None:
    pack = {"count": count or 1, "content": content}
    if not has_size(pack):
        return None
    if content is not None and unit in UNIT_TO_BASE:
        factor, basis = UNIT_TO_BASE[unit]
        return count or 1, round(content * factor, 6), basis
    return count or 1, content, unit


def _only(eans: list[str]) -> str | None:
    return eans[0] if len(eans) == 1 else None


def _openfoodfacts_size(session: Session, ean: str) -> tuple | None:
    cached = session.exec(select(BarcodeCache).where(BarcodeCache.ean == ean)).first()
    pack = format_from_openfoodfacts(cached.quantity if cached else None)
    if pack is None:
        return None
    return _size(pack["count"], pack["content"], pack["unit"])


def _known_ean(session: Session, item: ListItem) -> str | None:
    lines = session.exec(
        select(ListItem).where(
            ListItem.list_id == item.list_id,
            ListItem.name_folded == fold_name(item.name),
            col(ListItem.ean).is_not(None),
        )
    ).all()
    brand = fold_name(item.brand or "")
    sizes: dict[str, set[tuple]] = {}
    for line in lines:
        if line.ean is None or line.price_per == "KILOGRAM":
            continue
        if fold_name(line.brand or "") != brand:
            continue
        found = sizes.setdefault(line.ean, set())
        if (size := _size(line.pack_count, line.pack_content, line.pack_content_unit)) is not None:
            found.add(size)
    wanted = _size(item.pack_count, item.pack_content, item.pack_content_unit)
    if wanted is not None:
        matched = [ean for ean, found in sizes.items() if wanted in found]
        if matched:
            return _only(matched)
        sizeless = [ean for ean, found in sizes.items() if not found]
        return _only(
            [ean for ean in sizeless if _openfoodfacts_size(session, ean) in (None, wanted)]
        )
    return _only(list(sizes))


def inherit_ean(session: Session, item: ListItem) -> None:
    if item.ean is not None or item.price_per == "KILOGRAM":
        return
    ean = _known_ean(session, item)
    if ean is None:
        return
    item.ean = ean
    if not has_size(item.pack):
        format_from_ean(session, item, ean)
