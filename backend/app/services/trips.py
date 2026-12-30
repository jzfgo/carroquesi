from datetime import UTC, datetime, timedelta, tzinfo

from sqlalchemy import and_, func, or_
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, col, select

from app.db.change_log import note_purchase, noted_purchase_update
from app.db.models import ListItem, Purchase, ReceiptScan


def tears_off_at_for(instant: datetime, tz: tzinfo) -> datetime:
    if instant.tzinfo is None:
        raise ValueError("tears_off_at_for needs an aware instant")
    local = instant.astimezone(tz)
    next_midnight = datetime.combine(
        local.date() + timedelta(days=1),
        datetime.min.time(),
        tzinfo=tz,
    )
    return next_midnight.astimezone(UTC)


def prune_if_empty(session: Session, trip_id: str | None) -> None:
    if trip_id is None:
        return
    trip = session.get(Purchase, trip_id)
    if trip is None or trip.closed_at is not None:
        return
    session.flush()
    still_used = session.exec(
        select(ListItem.id).where(ListItem.purchase_id == trip_id).limit(1)
    ).first()
    has_paper = session.exec(
        select(ReceiptScan.id).where(ReceiptScan.purchase_id == trip_id).limit(1)
    ).first()
    if still_used is None and has_paper is None:
        session.delete(trip)


def ends_at(trip: Purchase) -> datetime:
    return trip.closed_at or trip.tears_off_at


def is_open(trip: Purchase, now: datetime) -> bool:
    return ends_at(trip) > now


def in_cart_predicate(now: datetime):
    return and_(
        col(ListItem.purchased_at).is_not(None),
        func.coalesce(Purchase.closed_at, Purchase.tears_off_at) > now,
    )


def in_scope_predicate(now: datetime):
    return or_(col(ListItem.purchased_at).is_(None), in_cart_predicate(now))


def find_open_trip(session: Session, list_id: str, now: datetime) -> Purchase | None:
    return session.exec(
        select(Purchase)
        .where(
            Purchase.list_id == list_id,
            col(Purchase.closed_at).is_(None),
            Purchase.tears_off_at > now,
        )
        .order_by(col(Purchase.tears_off_at).asc())
    ).first()


def open_trip_for(session: Session, list_id: str, now: datetime, tz: tzinfo) -> Purchase:
    trip = find_open_trip(session, list_id, now)
    if trip is not None:
        return trip
    trip = Purchase(list_id=list_id, opened_at=now, tears_off_at=tears_off_at_for(now, tz))
    try:
        with session.begin_nested():
            session.add(trip)
            session.flush()
    except IntegrityError:
        winner = find_open_trip(session, list_id, now)
        if winner is None:
            raise
        return winner
    return trip


class NothingToClose(Exception): ...


class NotInTheCart(Exception): ...


def close(
    session: Session,
    list_id: str,
    item_ids: list[str],
    store: str | None,
    total: float | None,
    now: datetime,
    purchase_id: str | None = None,
    dating: tuple[datetime, datetime, datetime] | None = None,
) -> Purchase:
    if purchase_id is not None:
        trip = session.exec(
            select(Purchase).where(
                Purchase.id == purchase_id,
                Purchase.list_id == list_id,
                col(Purchase.closed_at).is_(None),
            )
        ).first()
    else:
        trip = find_open_trip(session, list_id, now)
    if trip is None:
        raise NothingToClose()

    cart = list(session.exec(select(ListItem).where(ListItem.purchase_id == trip.id)).all())
    wanted = set(item_ids)
    selection = [item for item in cart if item.id in wanted]
    if len(selection) != len(wanted):
        raise NotInTheCart()
    if not selection:
        raise NothingToClose()

    opened_at = min(
        (item.purchased_at for item in selection if item.purchased_at is not None),
        default=trip.opened_at,
    )

    final_opened = dating[0] if dating else opened_at
    final_closed = dating[2] if dating else now

    if len(selection) == len(cart):
        values = {
            "opened_at": final_opened,
            "closed_at": final_closed,
            "store": store,
            "total": total,
        }
        if dating:
            values["tears_off_at"] = dating[1]
        claimed = session.exec(
            noted_purchase_update()
            .where(col(Purchase.id) == trip.id, col(Purchase.closed_at).is_(None))
            .values(**values)
        )
        if claimed.rowcount == 0:
            raise NothingToClose()
        note_purchase(session, list_id, trip.id)
        session.expire(trip)
        return trip

    split = Purchase(
        list_id=list_id,
        opened_at=final_opened,
        tears_off_at=dating[1] if dating else trip.tears_off_at,
        closed_at=final_closed,
        store=store,
        total=total,
    )
    session.add(split)
    session.flush()
    for item in selection:
        item.purchase_id = split.id
        session.add(item)
    trip.opened_at = min(
        (item.purchased_at for item in cart if item.id not in wanted and item.purchased_at),
        default=trip.opened_at,
    )
    session.add(trip)
    return split
