from collections.abc import Collection
from typing import Any

from sqlmodel import Session, col, select

from app.db.change_log import ITEM, LIST, MEMBER, PURCHASE, STORE
from app.db.models import List, ListChange, ListItem, ListMember, ListStore, Purchase, User
from app.schemas.changes import ListChangesRead, ListDeletions, ListHeader
from app.schemas.members import MemberRead
from app.schemas.purchases import PurchaseHeader
from app.schemas.stores import StoreRead
from app.services.item_read import read_items
from app.services.public_name import public_name
from app.services.trip_receipts import scanned_trips, stored_receipts


def _members(session: Session, rows: Collection[ListMember]) -> list[MemberRead]:
    if not rows:
        return []
    users = {
        user.id: user
        for user in session.exec(
            select(User).where(col(User.id).in_({member.user_id for member in rows}))
        ).all()
    }
    return [
        MemberRead(
            id=member.id,
            user_id=member.user_id,
            list_id=member.list_id,
            created_at=member.created_at,
            display_name=public_name(
                users[member.user_id].display_name, users[member.user_id].email
            ),
            photo_url=users[member.user_id].photo_url,
        )
        for member in rows
    ]


def read_members(session: Session, list_id: str) -> list[MemberRead]:
    return _members(
        session, session.exec(select(ListMember).where(ListMember.list_id == list_id)).all()
    )


def _purchases(session: Session, rows: Collection[Purchase]) -> list[PurchaseHeader]:
    ids = [trip.id for trip in rows]
    if not ids:
        return []
    scanned = scanned_trips(session, ids)
    receipts = stored_receipts(session, ids)
    return [
        PurchaseHeader(
            **trip.model_dump(), has_receipt=trip.id in scanned, receipt=receipts.get(trip.id)
        )
        for trip in rows
    ]


def _read(
    session: Session, lst: List, cursor: str | None, changed: dict[str, set[str]] | None
) -> ListChangesRead:
    def wanted(kind: str) -> set[str]:
        return changed.get(kind, set()) if changed is not None else set()

    def rows(kind: str, model: Any, key: Any) -> list[Any]:
        query = select(model).where(model.list_id == lst.id)
        if changed is not None:
            if not wanted(kind):
                return []
            query = query.where(col(key).in_(wanted(kind)))
        return list(session.exec(query).all())

    items = read_items(session, rows(ITEM, ListItem, ListItem.id))
    purchases = _purchases(session, rows(PURCHASE, Purchase, Purchase.id))
    stores = rows(STORE, ListStore, ListStore.store_key)
    members = _members(session, rows(MEMBER, ListMember, ListMember.user_id))
    header = None
    if changed is None or wanted(LIST):
        session.refresh(lst)
        header = ListHeader(id=lst.id, name=lst.name, emoji=lst.emoji, owner_id=lst.owner_id)
    return ListChangesRead(
        cursor=cursor,
        full=changed is None,
        header=header,
        items=items,
        purchases=purchases,
        stores=[StoreRead.model_validate(row, from_attributes=True) for row in stores],
        members=members,
        deleted=ListDeletions(
            items=sorted(wanted(ITEM) - {item.id for item in items}),
            purchases=sorted(wanted(PURCHASE) - {trip.id for trip in purchases}),
            members=sorted(wanted(MEMBER) - {member.user_id for member in members}),
        ),
    )


def read_changes(session: Session, lst: List, since: str | None) -> ListChangesRead:
    head = session.exec(
        select(ListChange.id, ListChange.revision)
        .where(ListChange.list_id == lst.id)
        .order_by(col(ListChange.revision).desc())
        .limit(1)
    ).first()
    if head is None:
        return _read(session, lst, None, None)
    cursor, latest = head
    start = None
    if since is not None:
        start = session.exec(
            select(ListChange.revision).where(ListChange.id == since, ListChange.list_id == lst.id)
        ).first()
    if start is None:
        return _read(session, lst, cursor, None)
    if start == latest:
        return _read(session, lst, since, {})
    changed: dict[str, set[str]] = {}
    pointers = session.exec(
        select(ListChange.kind, ListChange.entity_id).where(
            ListChange.list_id == lst.id, ListChange.revision > start
        )
    ).all()
    for kind, entity_id in pointers:
        changed.setdefault(kind, set()).add(entity_id)
    return _read(session, lst, cursor, changed)
