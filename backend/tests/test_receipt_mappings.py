from datetime import UTC, datetime, timedelta

import pytest
from sqlmodel import Session, select

from app.db.models import ListMember, ReceiptNameMapping
from app.services.receipt_mappings import learned_names, remember_receipt_name

T0 = datetime(2026, 12, 1, tzinfo=UTC)


def _join(session: Session, list_id: str, *users: str) -> None:
    session.add_all(ListMember(list_id=list_id, user_id=user) for user in users)
    session.commit()


def _confirm(session: Session, user: str, item_name: str, day: int = 0, store: str = "Dia") -> None:
    remember_receipt_name(
        session,
        store=store,
        receipt_name="LCHE ENT",
        item_name=item_name,
        item_brand=None,
        user_id=user,
        now=T0 + timedelta(days=day),
    )
    session.commit()


def _learned(session: Session, store: str | None = "Dia") -> list[str]:
    return learned_names(
        session, list_id="home", user_id="me", store=store, receipt_names=["LCHE ENT", "PAN"]
    ).get("lche ent", [])


@pytest.fixture(autouse=True)
def home(session: Session) -> None:
    _join(session, "home", "me", "partner", "flatmate")


def test_the_scanner_comes_first_then_members_by_recency(session: Session):
    _confirm(session, "me", "Mine", day=0)
    _confirm(session, "flatmate", "Older", day=1)
    _confirm(session, "partner", "Newer", day=2)

    assert _learned(session) == ["mine", "newer", "older"]


def test_a_stranger_changes_nothing(session: Session):
    _confirm(session, "me", "Leche")
    _confirm(session, "stranger", "Lejía", day=5)

    assert _learned(session) == ["leche"]
    assert len(session.exec(select(ReceiptNameMapping)).all()) == 2


@pytest.mark.parametrize(("strangers", "expected"), [(2, []), (3, ["leche"])])
def test_a_crowd_needs_three_voices(session: Session, strangers: int, expected: list[str]):
    for n in range(strangers):
        _join(session, f"list-{n}", f"stranger-{n}")
        _confirm(session, f"stranger-{n}", "Leche")

    assert _learned(session) == expected


def test_strangers_who_disagree_do_not_add_up(session: Session):
    for n, name in enumerate(["Leche", "Leche", "Lejía"]):
        _confirm(session, f"stranger-{n}", name)

    assert _learned(session) == []


def test_spellings_and_formats_of_one_name_add_up(session: Session):
    for n, name in enumerate(["Limón", "LIMON", "Limón 1L"]):
        _confirm(session, f"stranger-{n}", name)

    assert _learned(session) == ["limon"]


def test_people_linked_through_lists_are_one_voice(session: Session):
    _join(session, "ac", "a", "c")
    _join(session, "bc", "b", "c")
    for user in ("a", "b", "c", "d"):
        _confirm(session, user, "Leche")
    assert _learned(session) == []

    _confirm(session, "e", "Leche")
    assert _learned(session) == ["leche"]


def test_the_circle_comes_before_a_bigger_crowd(session: Session):
    _confirm(session, "partner", "Leche")
    for n in range(4):
        _confirm(session, f"stranger-{n}", "Lejía", day=1)

    assert _learned(session) == ["leche", "lejia"]


def test_the_crowd_name_with_more_voices_comes_first(session: Session):
    for n in range(4):
        _confirm(session, f"many-{n}", "Lejía")
    for n in range(3):
        _confirm(session, f"few-{n}", "Leche", day=1)

    assert _learned(session) == ["lejia", "leche"]


def test_a_tie_in_the_crowd_goes_to_the_newest_name(session: Session):
    for n in range(3):
        _confirm(session, f"a-{n}", "Leche")
        _confirm(session, f"b-{n}", "Lejía", day=1)

    assert _learned(session) == ["lejia", "leche"]


def test_two_from_one_list_do_not_silence_the_others(session: Session):
    for day, (user, list_id) in enumerate([("d", "l1"), ("c", "l3"), ("b", "l2"), ("a", "l1")]):
        _join(session, list_id, user)
        _confirm(session, user, "Leche", day=day)

    assert _learned(session) == ["leche"]


def test_someone_who_left_the_list_is_a_stranger(session: Session):
    _confirm(session, "partner", "Leche")
    member = session.exec(select(ListMember).where(ListMember.user_id == "partner")).one()
    session.delete(member)
    session.commit()

    assert _learned(session) == []


def test_confirming_again_replaces_your_own_name(session: Session):
    _confirm(session, "me", "Lejía")
    row = session.exec(select(ReceiptNameMapping)).one()
    assert row.created_at.replace(tzinfo=UTC) == T0
    assert row.updated_at.replace(tzinfo=UTC) == T0

    _confirm(session, "me", "Leche", day=1)

    row = session.exec(select(ReceiptNameMapping)).one()
    assert (row.item_name, row.use_count) == ("Leche", 2)
    assert row.updated_at.replace(tzinfo=UTC) == T0 + timedelta(days=1)
    assert _learned(session) == ["leche"]


def test_names_stay_with_their_store(session: Session):
    _confirm(session, "me", "Leche", store="DÍA")

    assert _learned(session, "dia") == ["leche"]
    assert _learned(session, "Lidl") == []
    assert _learned(session, None) == []
