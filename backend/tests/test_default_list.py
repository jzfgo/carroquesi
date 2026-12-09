from datetime import UTC, datetime
from unittest.mock import patch

import pytest
from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, col, select

from app.db.models import List, ListMember, User
from app.services.default_list import (
    backfill_all_defaults,
    ensure_default,
    has_default,
    resolve_default,
    set_default,
)


def _user(session: Session, uid: str) -> User:
    u = User(firebase_uid=uid, email=f"{uid}@example.com")
    session.add(u)
    session.flush()
    return u


def _list(session: Session, owner_id: str, name: str, updated_at: datetime) -> List:
    lst = List(name=name, owner_id=owner_id, updated_at=updated_at)
    session.add(lst)
    session.flush()
    return lst


def _member(session: Session, list_id: str, user_id: str) -> ListMember:
    m = ListMember(list_id=list_id, user_id=user_id)
    session.add(m)
    session.flush()
    return m


def test_backfill_pins_most_recently_updated_list(session: Session):
    user = _user(session, "u1")
    older = _list(session, user.id, "Older", datetime(2026, 1, 1, tzinfo=UTC))
    newer = _list(session, user.id, "Newer", datetime(2026, 6, 1, tzinfo=UTC))
    _member(session, older.id, user.id)
    _member(session, newer.id, user.id)

    assigned = backfill_all_defaults(session)

    assert assigned == 1
    defaults = session.exec(
        select(ListMember).where(
            ListMember.user_id == user.id, col(ListMember.is_default).is_(True)
        )
    ).all()
    assert len(defaults) == 1
    assert defaults[0].list_id == newer.id


def test_backfill_tiebreaker_is_deterministic(session: Session):
    user = _user(session, "u1")
    same = datetime(2026, 3, 1, tzinfo=UTC)
    a = _list(session, user.id, "A", same)
    b = _list(session, user.id, "B", same)
    _member(session, a.id, user.id)
    _member(session, b.id, user.id)

    backfill_all_defaults(session)

    defaults = session.exec(
        select(ListMember).where(
            ListMember.user_id == user.id, col(ListMember.is_default).is_(True)
        )
    ).all()
    assert len(defaults) == 1
    assert defaults[0].list_id == max(a.id, b.id)


def test_backfill_skips_users_already_flagged(session: Session):
    user = _user(session, "u1")
    keep = _list(session, user.id, "Keep", datetime(2026, 1, 1, tzinfo=UTC))
    other = _list(session, user.id, "Other", datetime(2026, 6, 1, tzinfo=UTC))
    _member(session, keep.id, user.id).is_default = True
    _member(session, other.id, user.id)
    session.flush()

    assigned = backfill_all_defaults(session)

    assert assigned == 0
    defaults = session.exec(
        select(ListMember).where(
            ListMember.user_id == user.id, col(ListMember.is_default).is_(True)
        )
    ).all()
    assert [d.list_id for d in defaults] == [keep.id]


def test_backfill_is_idempotent(session: Session):
    user = _user(session, "u1")
    lst = _list(session, user.id, "L", datetime(2026, 1, 1, tzinfo=UTC))
    _member(session, lst.id, user.id)

    assert backfill_all_defaults(session) == 1
    assert backfill_all_defaults(session) == 0


def test_backfill_covers_join_only_users(session: Session):
    owner = _user(session, "owner")
    joiner = _user(session, "joiner")
    shared = _list(session, owner.id, "Shared", datetime(2026, 1, 1, tzinfo=UTC))
    _member(session, shared.id, owner.id)
    _member(session, shared.id, joiner.id)

    backfill_all_defaults(session)

    assert has_default(session, joiner.id)


def test_ensure_default_is_noop_when_already_set(session: Session):
    user = _user(session, "u1")
    first = _list(session, user.id, "First", datetime(2026, 1, 1, tzinfo=UTC))
    second = _list(session, user.id, "Second", datetime(2026, 2, 1, tzinfo=UTC))
    m1 = _member(session, first.id, user.id)
    m1.is_default = True
    session.flush()
    m2 = _member(session, second.id, user.id)

    ensure_default(session, m2)

    assert m2.is_default is False
    assert m1.is_default is True


def test_database_refuses_a_second_default(session: Session):
    user = _user(session, "u1")
    a = _list(session, user.id, "A", datetime(2026, 1, 1, tzinfo=UTC))
    b = _list(session, user.id, "B", datetime(2026, 1, 1, tzinfo=UTC))
    session.add(ListMember(list_id=a.id, user_id=user.id, is_default=True))
    session.flush()

    session.add(ListMember(list_id=b.id, user_id=user.id, is_default=True))
    with pytest.raises(IntegrityError):
        session.flush()


def test_set_default_moves_the_default_whatever_the_row_order(session: Session):
    user = _user(session, "u1")
    lists = [_list(session, user.id, n, datetime(2026, 1, 1, tzinfo=UTC)) for n in "ABC"]
    members = [_member(session, lst.id, user.id) for lst in lists]
    by_id = sorted(members, key=lambda m: m.id)
    set_default(session, user.id, by_id[-1].list_id)
    session.flush()

    set_default(session, user.id, by_id[0].list_id)
    session.flush()

    default = resolve_default(session, user.id)
    assert default is not None
    assert default.id == by_id[0].list_id
    assert _defaults(session, user.id) == [by_id[0].list_id]


def test_ensure_default_leaves_the_loser_of_a_race_without_a_default(session: Session):
    user = _user(session, "u1")
    first = _list(session, user.id, "First", datetime(2026, 1, 1, tzinfo=UTC))
    second = _list(session, user.id, "Second", datetime(2026, 1, 1, tzinfo=UTC))
    winner = _member(session, first.id, user.id)
    loser = _member(session, second.id, user.id)
    session.exec(update(ListMember).where(col(ListMember.id) == winner.id).values(is_default=True))

    with patch("app.services.default_list.has_default", side_effect=_loses_the_first_check()):
        ensure_default(session, loser)
    session.flush()

    assert loser.is_default is False
    assert _defaults(session, user.id) == [first.id]


def _defaults(session: Session, user_id: str) -> list[str]:
    return list(
        session.exec(
            select(ListMember.list_id).where(
                ListMember.user_id == user_id, col(ListMember.is_default).is_(True)
            )
        ).all()
    )


def test_ensure_default_raises_when_no_default_explains_the_failure(session: Session):
    user = _user(session, "u1")
    first = _list(session, user.id, "First", datetime(2026, 1, 1, tzinfo=UTC))
    second = _list(session, user.id, "Second", datetime(2026, 1, 1, tzinfo=UTC))
    winner = _member(session, first.id, user.id)
    loser = _member(session, second.id, user.id)
    session.exec(update(ListMember).where(col(ListMember.id) == winner.id).values(is_default=True))

    with (
        patch("app.services.default_list.has_default", side_effect=[False, False]),
        pytest.raises(IntegrityError),
    ):
        ensure_default(session, loser)


def _loses_the_first_check():
    calls = 0

    def check(session: Session, user_id: str) -> bool:
        nonlocal calls
        calls += 1
        return calls > 1 and has_default(session, user_id)

    return check
