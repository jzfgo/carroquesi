import uuid
from collections.abc import Iterator
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy import ColumnElement, Table, delete, event, insert, inspect, or_, update
from sqlalchemy.orm import ORMExecuteState, SessionTransaction
from sqlmodel import Session, SQLModel, col, select

from app.core.fold import product_key
from app.db.models import (
    List,
    ListItem,
    ListMember,
    ListProduct,
    ListStore,
    Purchase,
    ReceiptScan,
)

ITEM = "item"
PURCHASE = "purchase"
STORE = "store"
MEMBER = "member"
LIST = "list"

KEPT_REVISIONS = 1000

_LISTS: Table = SQLModel.metadata.tables["lists"]
_CHANGES: Table = SQLModel.metadata.tables["list_changes"]
_PENDING = "list_changes"
_NOTED = "change_noted"
_LOGGED = (List, ListItem, ListMember, ListProduct, ListStore, Purchase, ReceiptScan)


class LoggedSession(Session):
    pass


@dataclass
class _Pending:
    rows: set[tuple[str, str]] = field(default_factory=set)
    trips: set[str] = field(default_factory=set)
    eans: set[str] = field(default_factory=set)
    products: set[tuple[str, str]] = field(default_factory=set)


def _pending(session: Session, list_id: str) -> _Pending:
    return session.info.setdefault(_PENDING, {}).setdefault(list_id, _Pending())


def note_purchase(session: Session, list_id: str, purchase_id: str) -> None:
    pending = _pending(session, list_id)
    pending.rows.add((PURCHASE, purchase_id))
    pending.trips.add(purchase_id)


def update_purchase(
    session: Session, trip: Purchase, condition: ColumnElement[bool], values: dict[str, Any]
) -> bool:
    result = session.exec(
        update(Purchase)
        .where(col(Purchase.id) == trip.id, condition)
        .values(**values)
        .execution_options(**{_NOTED: True})
    )
    if result.rowcount == 0:
        return False
    note_purchase(session, trip.list_id, trip.id)
    return True


def _values(row: SQLModel, name: str) -> set[Any]:
    current = getattr(row, name)
    return {current, *inspect(row).attrs[name].history.deleted}


def _changed(session: Session, row: SQLModel, *names: str) -> bool:
    if row in session.new or row in session.deleted:
        return True
    attrs = inspect(row).attrs
    return any(attrs[name].history.has_changes() for name in names)


def _note_item(session: Session, item: ListItem) -> None:
    pending = _pending(session, item.list_id)
    pending.rows.add((ITEM, item.id))
    if "KILOGRAM" not in _values(item, "price_per"):
        return
    if _changed(session, item, "price_per", "ean", "name", "brand"):
        pending.eans |= {ean for ean in _values(item, "ean") if ean}
        pending.products |= {
            product_key(name, brand)
            for name in _values(item, "name")
            for brand in _values(item, "brand")
        }


def _note(session: Session, row: object) -> None:
    match row:
        case ListItem():
            _note_item(session, row)
        case Purchase():
            note_purchase(session, row.list_id, row.id)
        case ReceiptScan():
            if _changed(
                session, row, "purchase_id", "file_path", "file_content_type", "file_pages"
            ):
                for purchase_id in _values(row, "purchase_id") - {None}:
                    note_purchase(session, row.list_id, purchase_id)
        case ListProduct():
            _pending(session, row.list_id).products.add((row.name_folded, row.brand_folded))
        case ListStore():
            if _changed(session, row, "display_name"):
                _pending(session, row.list_id).rows.add((STORE, row.store_key))
        case ListMember():
            if _changed(session, row):
                _pending(session, row.list_id).rows.add((MEMBER, row.user_id))
        case List():
            if _changed(session, row, "name", "emoji", "owner_id"):
                _pending(session, row.id).rows.add((LIST, row.id))


def _affected_lines(session: Session, list_id: str, pending: _Pending) -> Iterator[str]:
    if not (pending.trips or pending.eans or pending.products):
        return
    lines = session.exec(
        select(ListItem)
        .where(ListItem.list_id == list_id)
        .where(
            or_(
                col(ListItem.purchase_id).in_(pending.trips),
                col(ListItem.ean).in_(pending.eans),
                col(ListItem.name_folded).in_({name for name, _ in pending.products}),
            )
        )
        .execution_options(populate_existing=True)
    ).all()
    for line in lines:
        if (
            line.purchase_id in pending.trips
            or line.ean in pending.eans
            or product_key(line.name, line.brand) in pending.products
        ):
            yield line.id


def _insert(session: Session, list_id: str, revision: int, rows: set[tuple[str, str]]) -> None:
    session.exec(
        insert(_CHANGES),
        params=[
            {
                "id": str(uuid.uuid4()),
                "list_id": list_id,
                "revision": revision,
                "kind": kind,
                "entity_id": entity_id,
            }
            for kind, entity_id in sorted(rows)
        ],
    )


def _append(session: Session, list_id: str, pending: _Pending) -> None:
    revision = session.exec(
        update(_LISTS)
        .where(_LISTS.c.id == list_id)
        .values(revision=_LISTS.c.revision + 1)
        .returning(_LISTS.c.revision)
    ).scalar_one_or_none()
    if revision is None:
        return
    lines = {(ITEM, item_id) for item_id in _affected_lines(session, list_id, pending)}
    rows = pending.rows | lines
    if not rows:
        return
    _insert(session, list_id, revision, rows)
    session.exec(
        delete(_CHANGES).where(
            _CHANGES.c.list_id == list_id, _CHANGES.c.revision <= revision - KEPT_REVISIONS
        )
    )


def restart_change_logs(session: Session) -> None:
    session.exec(delete(_CHANGES))
    for list_id, revision in session.exec(select(List.id, List.revision)).all():
        _insert(session, list_id, revision, {(LIST, list_id)})


@event.listens_for(LoggedSession, "before_flush")
def _collect(session: Session, _context: object, _instances: object) -> None:
    changed = [row for row in session.dirty if session.is_modified(row)]
    for row in [*session.new, *changed, *session.deleted]:
        _note(session, row)


@event.listens_for(LoggedSession, "before_commit")
def _write(session: Session) -> None:
    if session.in_nested_transaction():
        return
    session.flush()
    pending = session.info.pop(_PENDING, {})
    for list_id in sorted(pending):
        _append(session, list_id, pending[list_id])


@event.listens_for(LoggedSession, "after_transaction_end")
def _forget(session: Session, transaction: SessionTransaction) -> None:
    if transaction.parent is None:
        session.info.pop(_PENDING, None)


@event.listens_for(LoggedSession, "do_orm_execute")
def _refuse_unlogged_bulk_write(state: ORMExecuteState) -> None:
    if not (state.is_update or state.is_delete) or state.bind_mapper is None:
        return
    model = state.bind_mapper.class_
    if model not in _LOGGED or state.execution_options.get(_NOTED):
        return
    if model is ListMember and state.is_update:
        return
    raise RuntimeError(f"A bulk write on {model.__name__} would miss the change log")
