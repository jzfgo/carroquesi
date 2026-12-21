from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, col, select

from app.db.models import BarcodeCache, Category, ListItem, ListProduct
from app.services.fold import fold_name, product_key

TYPED = "typed"
OFF = "off"


def vocabulary(session: Session) -> set[str]:
    return set(session.exec(select(Category.id)).all())


def category_from_tags(tags: list[str] | None, known: set[str]) -> str | None:
    for tag in reversed(tags or []):
        if tag in known:
            return tag
    return None


def _row(session: Session, list_id: str, key: tuple[str, str]) -> ListProduct | None:
    return session.exec(
        select(ListProduct).where(
            ListProduct.list_id == list_id,
            ListProduct.name_folded == key[0],
            ListProduct.brand_folded == key[1],
        )
    ).first()


def _set(row: ListProduct, category: str, source: str) -> None:
    if (row.category, row.category_source) != (category, source):
        row.category = category
        row.category_source = source
        row.updated_at = datetime.now(UTC)


def _write(
    session: Session,
    list_id: str,
    key: tuple[str, str],
    category: str,
    source: str,
    keeps: set[str],
    known: set[str],
) -> None:
    row = _row(session, list_id, key)
    if row is None:
        row = ListProduct(
            list_id=list_id,
            name_folded=key[0],
            brand_folded=key[1],
            category=category,
            category_source=source,
        )
        try:
            with session.begin_nested():
                session.add(row)
                session.flush()
            return
        except IntegrityError:
            row = _row(session, list_id, key)
            assert row is not None
    if row.category in known and row.category_source in keeps:
        return
    _set(row, category, source)
    session.add(row)


def _off_category(session: Session, ean: str, known: set[str]) -> str | None:
    tags = session.exec(select(BarcodeCache.categories_tags).where(BarcodeCache.ean == ean)).first()
    return category_from_tags(tags, known)


def place_from_ean(session: Session, item: ListItem) -> None:
    known = vocabulary(session)
    brand = fold_name(item.brand or "")
    lines = session.exec(
        select(ListItem)
        .where(
            ListItem.list_id == item.list_id,
            ListItem.name_folded == fold_name(item.name),
            col(ListItem.ean).is_not(None),
        )
        .order_by(col(ListItem.created_at).desc())
    ).all()
    for line in lines:
        if line.ean is None or fold_name(line.brand or "") != brand:
            continue
        if (category := _off_category(session, line.ean, known)) is not None:
            key = product_key(item.name, item.brand)
            _write(session, item.list_id, key, category, OFF, {TYPED}, known)
            return


def copy_on_rename(
    session: Session, list_id: str, old: tuple[str, str], new: tuple[str, str]
) -> None:
    if old == new:
        return
    known = vocabulary(session)
    source = _row(session, list_id, old)
    if source is None or source.category not in known:
        return
    everything = {TYPED, OFF, "ai"}
    _write(session, list_id, new, source.category, source.category_source, everything, known)


@dataclass(frozen=True)
class FillSummary:
    placed: int


def fill_from_off(session: Session) -> FillSummary:
    known = vocabulary(session)
    rows = session.exec(
        select(
            col(ListItem.list_id),
            col(ListItem.name),
            col(ListItem.brand),
            col(BarcodeCache.categories_tags),
        )
        .join(BarcodeCache, col(BarcodeCache.ean) == col(ListItem.ean))
        .order_by(col(ListItem.created_at).desc())
    ).all()
    latest: dict[tuple[str, tuple[str, str]], str] = {}
    for list_id, name, brand, tags in rows:
        product = (list_id, product_key(name, brand))
        if product in latest:
            continue
        if (category := category_from_tags(tags, known)) is not None:
            latest[product] = category
    stored = {
        (row.list_id, (row.name_folded, row.brand_folded)): row
        for row in session.exec(select(ListProduct)).all()
    }
    placed = 0
    for (list_id, key), category in latest.items():
        row = stored.get((list_id, key))
        if row is None:
            session.add(
                ListProduct(
                    list_id=list_id,
                    name_folded=key[0],
                    brand_folded=key[1],
                    category=category,
                    category_source=OFF,
                )
            )
        elif row.category_source == TYPED and row.category in known:
            continue
        elif (row.category, row.category_source) == (category, OFF):
            continue
        else:
            _set(row, category, OFF)
            session.add(row)
        placed += 1
    session.commit()
    return FillSummary(placed=placed)
