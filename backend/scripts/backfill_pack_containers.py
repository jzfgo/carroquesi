import argparse
import sys
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

from sqlmodel import Session, col, select, text

from app.db.models import ChainArticleMapping, List, ListItem, ReceiptNameMapping
from app.db.session import get_engine
from app.services.fold import fold_name
from app.services.pack_from_name import format_in_name, has_size, write_format
from app.services.pending_duplicate import find_pending_duplicate

DESCRIPTION = (
    "Move the container still in a line's name (brik, botella, lata…) to its "
    "format. Learned name mappings follow the new names, except a name a "
    "skipped line keeps. One-off: delete this script and its test once it has "
    "run in production. Without --apply it is a read-only dry run that prints "
    "every change."
)


@dataclass
class ItemChange:
    item: ListItem
    name: str
    pack: dict
    source: str


@dataclass
class MappingChange:
    row: ReceiptNameMapping | ChainArticleMapping
    name: str


@dataclass
class Skipped:
    item: ListItem
    reason: str


@dataclass
class Plan:
    items: list[ItemChange]
    mappings: list[MappingChange]
    skipped: list[Skipped]


def _container_in(name: str) -> tuple[str, dict] | None:
    found = format_in_name(name)
    if found is None or found[1]["container"] is None:
        return None
    return found


def _plan_item(item: ListItem) -> ItemChange | str | None:
    found = _container_in(item.name)
    if found is None:
        return None
    if item.price_per == "KILOGRAM":
        return "se vende al peso"
    name, read = found
    current = item.pack
    if has_size(read):
        return "el nombre trae también un tamaño"
    if current is None:
        return ItemChange(item, name, read, "name")
    if current["container"] not in (None, read["container"]):
        return f"ya tiene el envase «{current['container']}»"
    return ItemChange(
        item, name, {**current, "container": read["container"]}, item.pack_source or "name"
    )


def plan(session: Session) -> Plan:
    items: list[ItemChange] = []
    skipped: list[Skipped] = []
    lines = session.exec(select(ListItem).order_by(col(ListItem.list_id), col(ListItem.name))).all()
    planned_pending: set[tuple[str, str]] = set()
    for item in lines:
        change = _plan_item(item)
        if change is None:
            continue
        if isinstance(change, str):
            skipped.append(Skipped(item, change))
            continue
        if item.purchased_at is None:
            key = (item.list_id, fold_name(change.name))
            twin = find_pending_duplicate(session, item.list_id, change.name, item.ean)
            if key in planned_pending or (twin is not None and twin.id != item.id):
                skipped.append(Skipped(item, f"otro «{change.name}» ya está pendiente"))
                continue
            planned_pending.add(key)
        items.append(change)

    kept_anywhere = {fold_name(skip.item.name) for skip in skipped}
    kept_in_list = {(skip.item.list_id, fold_name(skip.item.name)) for skip in skipped}

    def kept(row: ReceiptNameMapping | ChainArticleMapping) -> bool:
        if isinstance(row, ChainArticleMapping):
            return (row.list_id, fold_name(row.item_name)) in kept_in_list
        return fold_name(row.item_name) in kept_anywhere

    mappings: list[MappingChange] = []
    for model in (ReceiptNameMapping, ChainArticleMapping):
        for row in session.exec(select(model)).all():
            found = _container_in(row.item_name)
            if found is None or kept(row):
                continue
            if not has_size(found[1]):
                mappings.append(MappingChange(row, found[0]))
    return Plan(items, mappings, skipped)


def apply(session: Session, planned: Plan) -> None:
    for change in planned.items:
        item = change.item
        container_source = (item.pack_container and item.pack_container_source) or "name"
        item.name = change.name
        write_format(item, change.pack, change.source, container_source)
        session.add(item)
    touched = {change.item.list_id for change in planned.items}
    for lst in session.exec(select(List).where(col(List.id).in_(touched))).all():
        lst.updated_at = datetime.now(UTC)
        session.add(lst)
    for change in planned.mappings:
        change.row.item_name = change.name
        session.add(change.row)


def _pack(pack: dict) -> str:
    parts = []
    if pack["content"] is not None:
        content = f"{pack['content']:g} {pack['unit']}".replace(".", ",")
        parts.append(f"{pack['count']} × {content}" if pack["count"] > 1 else content)
    elif pack["count"] > 1:
        parts.append(f"pack de {pack['count']}")
    if pack["container"]:
        parts.append(pack["container"])
    return " · ".join(parts)


def _report(planned: Plan) -> None:
    for change in planned.items:
        item = change.item
        print(f"[línea] {item.id} «{item.name}» → «{change.name}» · {_pack(change.pack)}")
    for change in planned.mappings:
        table = change.row.__tablename__
        print(f"[{table}] {change.row.id} «{change.row.item_name}» → «{change.name}»")
    for skip in planned.skipped:
        print(f"[omitida] {skip.item.id} «{skip.item.name}»: {skip.reason}")
    print()
    print(
        f"{len(planned.items)} líneas, {len(planned.mappings)} emparejamientos, "
        f"{len(planned.skipped)} omitidas."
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
        planned = plan(session)
        _report(planned)
        if args.apply:
            apply(session, planned)
            session.commit()
            print("Aplicado.")
        else:
            print("Prueba en seco: nada escrito. Repite con --apply para escribir.")


if __name__ == "__main__":
    main()
