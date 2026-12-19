import argparse
import sys
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

from sqlmodel import Session, col, select, text

from app.db.models import BarcodeCache
from app.db.session import get_engine
from app.services.off_product import OffProduct, fetch_product

PAUSE_SECONDS = 1.0
BATCH = 50

DESCRIPTION = (
    "Look up again in Open Food Facts every cached EAN stored before its "
    "categories were, and fill categories_tags and category. Name, brand, "
    "stores and quantity are left as they are. One-off: delete this script "
    "and its test once it has run in production. Without --apply it is a "
    "read-only dry run that still asks OFF, and prints what it would write. "
    f"With --apply it commits every {BATCH} EANs, so an interrupted run keeps "
    "what it saved and the next run picks up the rest."
)


@dataclass
class Change:
    row: BarcodeCache
    categories_tags: list[str]
    category: str | None


@dataclass
class Plan:
    changes: list[Change]
    unanswered: list[BarcodeCache]


def backfill(
    session: Session,
    *,
    write: bool,
    fetch: Callable[[str], OffProduct | None] = fetch_product,
    pause: Callable[[], None] = lambda: time.sleep(PAUSE_SECONDS),
    batch: int = BATCH,
) -> Plan:
    rows = session.exec(
        select(BarcodeCache)
        .where(col(BarcodeCache.categories_tags).is_(None))
        .order_by(col(BarcodeCache.ean))
    ).all()
    changes: list[Change] = []
    unanswered: list[BarcodeCache] = []
    for i, row in enumerate(rows):
        if i:
            pause()
        found = fetch(row.ean)
        if found is None:
            unanswered.append(row)
            continue
        changes.append(Change(row, found.categories_tags, found.category))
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
        print(f"{change.row.ean} «{change.row.name}» → {change.category or '—'} · [{tags}]")
    for row in planned.unanswered:
        print(f"[sin respuesta] {row.ean} «{row.name}»")
    with_category = sum(1 for change in planned.changes if change.category)
    print()
    print(
        f"{len(planned.changes)} EAN, {with_category} con categoría, "
        f"{len(planned.unanswered)} sin respuesta de OFF."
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
