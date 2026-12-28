from datetime import UTC, datetime

import pytest
from sqlmodel import Session

from app.db.models import List, ListItem, Purchase, User
from app.schemas.items import PackFormat
from app.services.item_read import read_items


def _line(session: Session, user: User) -> ListItem:
    lst = List(name="Compra", owner_id=user.id)
    session.add(lst)
    session.commit()
    bought_at = datetime(2026, 12, 1, 12, tzinfo=UTC)
    trip = Purchase(
        list_id=lst.id, tears_off_at=bought_at, closed_at=bought_at, store="Mercadona", total=3.0
    )
    session.add(trip)
    session.commit()
    line = ListItem(
        list_id=lst.id,
        name="Agua",
        name_as_entered="Agua 6x1,5L",
        brand="Bezoya",
        added_by=user.id,
        pack_count=6,
        pack_content=1.5,
        pack_content_unit="l",
        pack_source="name",
        price=3.0,
        price_before=3.5,
        purchased_at=bought_at,
        purchase_id=trip.id,
    )
    session.add(line)
    session.commit()
    return line


def test_a_read_carries_the_lines_own_fields_and_its_trips(session: Session, user: User):
    line = _line(session, user)

    [read] = read_items(session, [line])

    assert read.id == line.id
    assert read.name_as_entered == "Agua 6x1,5L"
    assert read.pack == PackFormat(count=6, content=1.5, unit="l")
    assert read.pack_source == "name"
    assert read.price_before == 3.5
    assert read.purchase_store == "Mercadona"


def test_a_read_never_looks_up_a_field_the_line_lacks(
    session: Session, user: User, monkeypatch: pytest.MonkeyPatch
):
    line = _line(session, user)
    missing: list[str] = []

    def lookup(self: ListItem, name: str):
        missing.append(name)
        raise AttributeError(name)

    monkeypatch.setattr(ListItem, "__getattr__", lookup, raising=False)

    read_items(session, [line])

    assert missing == []
