from collections.abc import Sequence
from datetime import UTC, datetime

from pydantic import TypeAdapter
from sqlmodel import Session, col, select

from app.db.models import Category, ListItem, ListProduct, Purchase, ReceiptScan
from app.schemas.categories import CategoryRead, CategorySource
from app.schemas.items import ItemRead
from app.services import trips
from app.services.fold import product_key

ORPHAN_PURCHASE_ENDS_AT = datetime(1970, 1, 1, tzinfo=UTC)

_CATEGORY_SOURCE: TypeAdapter[CategorySource] = TypeAdapter(CategorySource)

_LINE_FIELDS = tuple(name for name in ItemRead.model_fields if hasattr(ListItem, name))


def _categories(
    session: Session, items: Sequence[ListItem]
) -> dict[tuple[str, tuple[str, str]], tuple[CategoryRead, CategorySource]]:
    keys = [product_key(item.name, item.brand) for item in items]
    rows = session.exec(
        select(ListProduct, col(Category.name_es))
        .join(Category, col(Category.id) == col(ListProduct.category))
        .where(
            col(ListProduct.list_id).in_({item.list_id for item in items}),
            col(ListProduct.name_folded).in_({name for name, _ in keys}),
            col(ListProduct.brand_folded).in_({brand for _, brand in keys}),
        )
    ).all()
    return {
        (row.list_id, (row.name_folded, row.brand_folded)): (
            CategoryRead(id=row.category, name=name_es),
            _CATEGORY_SOURCE.validate_python(row.category_source),
        )
        for row, name_es in rows
    }


def read_items(session: Session, items: Sequence[ListItem]) -> list[ItemRead]:
    if not items:
        return []
    trip_ids = {item.purchase_id for item in items if item.purchase_id is not None}
    trips_by_id: dict[str, Purchase] = {}
    scanned: set[str | None] = set()
    if trip_ids:
        trips_by_id = {
            trip.id: trip
            for trip in session.exec(select(Purchase).where(col(Purchase.id).in_(trip_ids))).all()
        }
        scanned = set(
            session.exec(
                select(ReceiptScan.purchase_id)
                .where(col(ReceiptScan.purchase_id).in_(trip_ids))
                .distinct()
            ).all()
        )
    weighed = session.exec(
        select(ListItem.list_id, ListItem.name, ListItem.brand, ListItem.ean).where(
            col(ListItem.list_id).in_({item.list_id for item in items}),
            col(ListItem.price_per) == "KILOGRAM",
        )
    ).all()
    weighed_eans = {(list_id, ean) for list_id, _, _, ean in weighed if ean}
    weighed_products = {(list_id, product_key(name, brand)) for list_id, name, brand, _ in weighed}
    categories = _categories(session, items)

    reads = []
    for item in items:
        facts: dict[str, object] = {
            "bought_by_weight": (item.list_id, item.ean) in weighed_eans
            if item.ean
            else (item.list_id, product_key(item.name, item.brand)) in weighed_products
        }
        placed = categories.get((item.list_id, product_key(item.name, item.brand)))
        if placed is not None:
            facts["category"], facts["category_source"] = placed
        trip = trips_by_id.get(item.purchase_id) if item.purchase_id else None
        if trip is not None:
            facts["purchase_ends_at"] = trips.ends_at(trip)
            facts["purchase_has_receipt"] = trip.id in scanned
            facts["purchase_store"] = trip.store
        elif item.purchased_at is not None:
            facts["purchase_ends_at"] = ORPHAN_PURCHASE_ENDS_AT
        line = {name: getattr(item, name) for name in _LINE_FIELDS}
        reads.append(ItemRead.model_validate(line | facts))
    return reads


def read_item(session: Session, item: ListItem) -> ItemRead:
    return read_items(session, [item])[0]
