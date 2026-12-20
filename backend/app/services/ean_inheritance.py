from sqlmodel import Session, col, select

from app.db.models import ListItem
from app.services.fold import fold_name
from app.services.pack_from_name import format_from_ean, has_size


def _size(pack: dict | None) -> tuple | None:
    if pack is None or not has_size(pack):
        return None
    return pack["count"], pack["content"], pack["unit"]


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
        if fold_name(line.brand or "") != brand:
            continue
        assert line.ean is not None
        found = sizes.setdefault(line.ean, set())
        if (size := _size(line.pack)) is not None:
            found.add(size)
    wanted = _size(item.pack)
    if wanted is not None:
        matched = [ean for ean, found in sizes.items() if wanted in found]
        if matched:
            return matched[0] if len(matched) == 1 else None
        sizes = {ean: found for ean, found in sizes.items() if not found}
    return next(iter(sizes)) if len(sizes) == 1 else None


def inherit_ean(session: Session, item: ListItem) -> None:
    if item.ean is not None or item.price_per == "KILOGRAM":
        return
    ean = _known_ean(session, item)
    if ean is None:
        return
    item.ean = ean
    format_from_ean(session, item, ean)
