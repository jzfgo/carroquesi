from collections.abc import Iterable
from datetime import datetime

from sqlmodel import Session, col, select

from app.db.models import ListMember, ReceiptNameMapping
from app.services.pack_from_name import name_without_format
from app.services.receipt_matcher import normalise
from app.services.store_key import store_key

CROWD_MIN_VOICES = 3


def remember_receipt_name(
    session: Session,
    *,
    store: str,
    receipt_name: str,
    item_name: str,
    item_brand: str | None,
    user_id: str,
    now: datetime,
) -> None:
    key = store_key(store)
    name = normalise(receipt_name)
    row = session.exec(
        select(ReceiptNameMapping).where(
            ReceiptNameMapping.store == key,
            ReceiptNameMapping.receipt_name == name,
            ReceiptNameMapping.confirmed_by == user_id,
        )
    ).first()
    if row is None:
        row = ReceiptNameMapping(
            store=key,
            receipt_name=name,
            item_name=item_name,
            item_brand=item_brand,
            confirmed_by=user_id,
            created_at=now,
            updated_at=now,
        )
    else:
        row.item_name = item_name
        row.item_brand = item_brand
        row.use_count += 1
        row.updated_at = now
    session.add(row)


def learned_names(
    session: Session,
    *,
    list_id: str,
    user_id: str,
    store: str | None,
    receipt_names: Iterable[str],
) -> dict[str, list[str]]:
    if not store:
        return {}
    rows = session.exec(
        select(
            ReceiptNameMapping.receipt_name,
            ReceiptNameMapping.item_name,
            ReceiptNameMapping.confirmed_by,
        )
        .where(
            ReceiptNameMapping.store == store_key(store),
            col(ReceiptNameMapping.receipt_name).in_({normalise(name) for name in receipt_names}),
        )
        .order_by(col(ReceiptNameMapping.updated_at).desc())
    ).all()
    if not rows:
        return {}
    votes: dict[str, dict[str, str]] = {}
    for receipt_name, item_name, voter in rows:
        votes.setdefault(receipt_name, {})[voter] = normalise(name_without_format(item_name))

    circle = set(
        session.exec(select(ListMember.user_id).where(ListMember.list_id == list_id)).all()
    )
    lists_by_voter = _lists_by_voter(session, {voter for _, _, voter in rows})
    return {
        receipt_name: [
            *_circle_names(by_voter, circle, user_id),
            *_crowd_names(by_voter, lists_by_voter),
        ]
        for receipt_name, by_voter in votes.items()
    }


def _circle_names(by_voter: dict[str, str], circle: set[str], user_id: str) -> list[str]:
    voters = sorted((v for v in by_voter if v in circle), key=lambda voter: voter != user_id)
    return [by_voter[voter] for voter in voters]


def _crowd_names(by_voter: dict[str, str], lists_by_voter: dict[str, set[str]]) -> list[str]:
    voters_by_name: dict[str, list[str]] = {}
    for voter, name in by_voter.items():
        voters_by_name.setdefault(name, []).append(voter)
    voices = {
        name: _independent_voices([lists_by_voter[voter] for voter in voters])
        for name, voters in voters_by_name.items()
    }
    agreed = [name for name, count in voices.items() if count >= CROWD_MIN_VOICES]
    return sorted(agreed, key=lambda name: -voices[name])


def _lists_by_voter(session: Session, voters: set[str]) -> dict[str, set[str]]:
    lists: dict[str, set[str]] = {voter: set() for voter in voters}
    memberships = session.exec(
        select(ListMember.user_id, ListMember.list_id).where(col(ListMember.user_id).in_(voters))
    ).all()
    for voter, list_id in memberships:
        lists[voter].add(list_id)
    return lists


def _independent_voices(lists_of_each_voter: list[set[str]]) -> int:
    groups: list[set[str]] = []
    for lists in lists_of_each_voter:
        connected = [group for group in groups if group & lists]
        apart = [group for group in groups if not group & lists]
        groups = [*apart, lists.union(*connected)]
    return len(groups)
