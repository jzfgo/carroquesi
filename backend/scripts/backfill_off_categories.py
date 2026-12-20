import argparse
import re
import sys
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

from sqlalchemy import func
from sqlmodel import Session, col, select, text

from app.db.models import BarcodeCache, ListItem
from app.db.session import get_engine
from app.routers.barcode import _EAN_PATTERN
from app.services.off_product import OffProduct, OffRateLimited, OffUnavailable, fetch_product

PAUSE_SECONDS = 1.0
BATCH = 50

DESCRIPTION = (
    "Look up again in Open Food Facts every cached EAN stored before its "
    "categories were, and fill categories_tags and category. Name, brand, "
    "stores and quantity are left as they are. Every EAN a list line carries "
    "with no cache row gets a full row, as a scan would store it. One-off: "
    "delete this script and its test once it has run in production. Without --apply it is a "
    "read-only dry run that still asks OFF, and prints what it would write. "
    f"With --apply it commits every {BATCH} EANs, so an interrupted run keeps "
    "what it saved and the next run picks up the rest."
)


@dataclass
class Pending:
    ean: str
    name: str
    row: BarcodeCache | None


@dataclass
class Change:
    row: BarcodeCache
    categories_tags: list[str]
    category: str | None
    new: bool


@dataclass
class Plan:
    changes: list[Change]
    unanswered: list[Pending]


def _pending(session: Session) -> list[Pending]:
    rows = session.exec(
        select(BarcodeCache)
        .where(col(BarcodeCache.categories_tags).is_(None))
        .order_by(col(BarcodeCache.ean))
    ).all()
    missing = session.exec(
        select(ListItem.ean, func.min(ListItem.name))
        .outerjoin(BarcodeCache, col(BarcodeCache.ean) == col(ListItem.ean))
        .where(col(ListItem.ean).is_not(None), col(BarcodeCache.id).is_(None))
        .group_by(col(ListItem.ean))
        .order_by(col(ListItem.ean))
    ).all()
    return [Pending(row.ean, row.name, row) for row in rows] + [
        Pending(ean, name, None) for ean, name in missing if ean and re.fullmatch(_EAN_PATTERN, ean)
    ]


def _cache_row(ean: str, found: OffProduct) -> BarcodeCache:
    return BarcodeCache(
        ean=ean,
        name=found.name,
        brand=found.brand,
        stores=found.stores,
        quantity=found.quantity,
    )


def backfill(
    session: Session,
    *,
    write: bool,
    fetch: Callable[[str], OffProduct | None] = fetch_product,
    pause: Callable[[], None] = lambda: time.sleep(PAUSE_SECONDS),
    batch: int = BATCH,
) -> Plan:
    changes: list[Change] = []
    unanswered: list[Pending] = []
    pendings = _pending(session)
    for i, pending in enumerate(pendings):
        if i:
            pause()
        try:
            found = fetch(pending.ean)
        except OffRateLimited:
            unanswered.extend(pendings[i:])
            break
        except OffUnavailable:
            found = None
        if found is None:
            unanswered.append(pending)
            continue
        row = pending.row or _cache_row(pending.ean, found)
        changes.append(Change(row, found.categories_tags, found.category, pending.row is None))
        if write:
            row.categories_tags = found.categories_tags
            row.category = found.category
            session.add(row)
            if len(changes) % batch == 0:
                session.commit()
    if write:
        session.commit()
    return Plan(changes, unanswered)


def _report(planned: Plan) -> None:
    for change in planned.changes:
        tags = ", ".join(change.categories_tags) or "—"
        mark = "[nueva] " if change.new else ""
        print(f"{mark}{change.row.ean} «{change.row.name}» → {change.category or '—'} · [{tags}]")
    for pending in planned.unanswered:
        print(f"[sin respuesta] {pending.ean} «{pending.name}»")
    with_category = sum(1 for change in planned.changes if change.category)
    new = sum(1 for change in planned.changes if change.new)
    print()
    print(
        f"{len(planned.changes)} EAN ({new} sin caché hasta ahora), "
        f"{with_category} con categoría, {len(planned.unanswered)} sin respuesta de OFF."
    )


def _read_only(session: Session) -> None:
    dialect = session.get_bind().dialect.name
    if dialect == "postgresql":
        session.connection().execute(text("SET TRANSACTION READ ONLY"))
    elif dialect == "sqlite":
        session.connection().execute(text("PRAGMA query_only = ON"))


def main() -> None:
    parser = argparse.ArgumentParser(description=DESCRIPTION)
    parser.add_argument("--apply", action="store_true", help="write the changes")
    args = parser.parse_args()

    with Session(get_engine()) as session:
        if not args.apply:
            _read_only(session)
        planned = backfill(session, write=args.apply)
        _report(planned)
        if args.apply:
            print("Aplicado.")
        else:
            print("Prueba en seco: nada escrito. Repite con --apply para escribir.")


if __name__ == "__main__":
    main()
