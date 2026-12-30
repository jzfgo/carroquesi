import json
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from unittest.mock import patch
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient
from sqlmodel import Session, col, select

from app.db.models import (
    ChainArticleMapping,
    List,
    ListItem,
    ListStore,
    Purchase,
    ReceiptScan,
)

_MADRID = ZoneInfo("Europe/Madrid")
_STACK_VECTORS = json.loads(
    (
        Path(__file__).parent.parent.parent / "frontend" / "src" / "lib" / "tripStackVectors.json"
    ).read_text()
)


def _today_in_madrid() -> date:
    return datetime.now(_MADRID).date()


def _create_list(client):
    return client.post("/lists", json={"name": "Casa"}).json()


def _add(client, list_id: str, name: str, **fields) -> dict:
    return client.post(f"/lists/{list_id}/items", json={"name": name, **fields}).json()


def _tap(client, list_id: str, name: str, **fields) -> dict:
    item = _add(client, list_id, name, **fields)
    return client.patch(f"/lists/{list_id}/items/{item['id']}", json={"purchased": True}).json()


def _items_by_name(client, list_id: str) -> dict:
    return {i["name"]: i for i in client.get(f"/lists/{list_id}/items").json()}


def _close(client, list_id: str, **body):
    return client.post(f"/lists/{list_id}/purchases/close", json=body)


def _lines(*items) -> list[dict]:
    return [{"item_id": item["id"]} for item in items]


def _pid(session: Session, item: dict) -> str | None:
    row = session.get_one(ListItem, item["id"])
    session.refresh(row)
    return row.purchase_id


def _tear_off(session: Session, item: dict, days_ago: int) -> str:
    now = datetime.now(UTC)
    row = session.get_one(ListItem, item["id"])
    trip = session.get_one(Purchase, row.purchase_id)
    trip.opened_at = now - timedelta(days=days_ago)
    trip.tears_off_at = now - timedelta(days=days_ago - 1)
    session.add(trip)
    row.purchased_at = now - timedelta(days=days_ago)
    session.add(row)
    session.commit()
    return trip.id


def test_closing_the_whole_cart_closes_the_trip_in_place(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    bread = _tap(client, lst["id"], "Pan")
    cart_id = _pid(session, milk)
    assert cart_id == _pid(session, bread)

    response = _close(client, lst["id"], store="Lidl", total=14.60, lines=_lines(milk, bread))

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == cart_id
    assert body["store"] == "Lidl"
    assert body["total"] == 14.60
    assert body["closed_at"] is not None


def test_a_close_refuses_a_brand_over_the_limit(client: TestClient):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    too_long = "a" * 201

    corrected = _close(
        client, lst["id"], store="Lidl", lines=[{"item_id": milk["id"], "brand": too_long}]
    )
    added = _close(
        client,
        lst["id"],
        store="Lidl",
        lines=_lines(milk),
        new_items=[{"name": "Pan", "brand": too_long}],
    )

    assert (corrected.status_code, added.status_code) == (422, 422)


def test_a_close_line_corrects_the_products_name_and_brand(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Lehce")

    response = _close(
        client,
        lst["id"],
        store="Lidl",
        lines=[{"item_id": milk["id"], "name": "Leche entera", "brand": "Hacendado"}],
    )

    assert response.status_code == 200
    row = session.get_one(ListItem, milk["id"])
    session.refresh(row)
    assert row.name == "Leche entera"
    assert row.brand == "Hacendado"


def _close_dated(client: TestClient, list_id: str, day, **body):
    return client.post(
        f"/lists/{list_id}/purchases/close",
        json={"date": day.isoformat(), **body},
        headers={"X-Client-Timezone": str(_MADRID)},
    )


def test_a_back_dated_close_files_the_ticket_under_its_day(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    day = _today_in_madrid() - timedelta(days=7)

    response = _close_dated(client, lst["id"], day, store="Lidl", lines=_lines(milk))

    assert response.status_code == 200
    body = response.json()
    assert body["closed_at"] == body["tears_off_at"]
    opened = datetime.fromisoformat(body["opened_at"])
    closed = datetime.fromisoformat(body["closed_at"])
    assert opened < closed
    assert closed < datetime.now(UTC)


def test_a_same_day_close_is_unchanged_by_the_date_extension(client: TestClient):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")

    body = _close(client, lst["id"], store="Lidl", lines=_lines(milk)).json()

    assert body["closed_at"] != body["tears_off_at"]
    assert datetime.fromisoformat(body["tears_off_at"]) > datetime.fromisoformat(body["closed_at"])


def test_a_close_dated_today_lands_closed_at_now_not_the_future_tearoff(client: TestClient):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")

    body = _close_dated(
        client, lst["id"], _today_in_madrid(), store="Lidl", lines=_lines(milk)
    ).json()

    closed = datetime.fromisoformat(body["closed_at"])
    tears = datetime.fromisoformat(body["tears_off_at"])
    now = datetime.now(UTC)
    assert closed < tears
    assert closed <= now


def test_a_future_dated_close_is_rejected(client: TestClient):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    day = _today_in_madrid() + timedelta(days=1)

    assert _close_dated(client, lst["id"], day, store="Lidl", lines=_lines(milk)).status_code == 422


def test_closing_a_subset_splits_a_new_ticket_and_leaves_the_rest_open(
    client: TestClient, session: Session
):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    bread = _tap(client, lst["id"], "Pan")
    cart_id = _pid(session, milk)
    assert cart_id == _pid(session, bread)

    response = _close(client, lst["id"], store="Lidl", total=5.0, lines=_lines(milk))

    assert response.status_code == 200
    closed = response.json()
    assert closed["id"] != cart_id
    assert _pid(session, milk) == closed["id"]
    assert _pid(session, bread) == cart_id
    assert session.get_one(Purchase, cart_id).closed_at is None


def test_the_two_shop_evening_ends_with_two_tickets_and_no_open_trip(
    client: TestClient, session: Session
):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    bread = _tap(client, lst["id"], "Pan")
    oil = _tap(client, lst["id"], "Aceite")
    rice = _tap(client, lst["id"], "Arroz")

    lidl = _close(client, lst["id"], store="Lidl", total=14.60, lines=_lines(milk, bread)).json()
    mercadona = _close(client, lst["id"], store="Mercadona", lines=_lines(oil, rice)).json()

    assert lidl["id"] != mercadona["id"]
    assert _pid(session, milk) == _pid(session, bread) == lidl["id"]
    assert _pid(session, oil) == _pid(session, rice) == mercadona["id"]
    open_trips = session.exec(
        select(Purchase).where(Purchase.list_id == lst["id"], col(Purchase.closed_at).is_(None))
    ).all()
    assert open_trips == []


def test_closing_a_torn_off_trip_by_name(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    trip_id = _tear_off(session, milk, days_ago=3)

    response = _close(
        client,
        lst["id"],
        purchase_id=trip_id,
        store="Mercadona",
        lines=[{"item_id": milk["id"], "price": 1.19}],
    )

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == trip_id
    assert body["store"] == "Mercadona"
    tears_off_at = datetime.fromisoformat(body["tears_off_at"])
    assert tears_off_at < datetime.now(UTC)


def test_closing_an_already_closed_trip_returns_409(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    trip_id = _pid(session, milk)
    first = _close(client, lst["id"], store="Lidl", total=14.60, lines=_lines(milk))
    assert first.status_code == 200

    response = _close(client, lst["id"], purchase_id=trip_id, store="Mercadona", lines=_lines(milk))

    assert response.status_code == 409


def test_closing_with_no_open_trip_returns_409(client: TestClient):
    lst = _create_list(client)
    pending = _add(client, lst["id"], "Leche")

    response = _close(client, lst["id"], store="Lidl", lines=_lines(pending))

    assert response.status_code == 409


def test_a_concurrent_close_is_refused_not_overwritten(
    client: TestClient, session: Session, monkeypatch
):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    winner = _close(client, lst["id"], store="Lidl", total=14.60, lines=_lines(milk))
    assert winner.status_code == 200
    trip = session.get_one(Purchase, winner.json()["id"])

    real_exec = session.exec

    def stale_resolve(statement, *args, **kwargs):
        if statement.is_select and "purchases.closed_at IS NULL" in str(statement):

            class _Stale:
                def first(self):
                    return trip

            return _Stale()
        return real_exec(statement, *args, **kwargs)

    monkeypatch.setattr(session, "exec", stale_resolve)

    response = _close(client, lst["id"], store="Mercadona", total=8.30, lines=_lines(milk))

    assert response.status_code == 409
    session.rollback()
    session.refresh(trip)
    assert trip.store == "Lidl"
    assert trip.total == 14.60


def test_a_close_with_no_lines_is_rejected(client: TestClient):
    lst = _create_list(client)
    _tap(client, lst["id"], "Leche")

    assert _close(client, lst["id"], store="Lidl").status_code == 422
    assert _close(client, lst["id"], store="Lidl", lines=[]).status_code == 422


def test_naming_an_unknown_item_returns_400_and_files_nothing(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    cart_id = _pid(session, milk)

    response = _close(
        client,
        lst["id"],
        store="Lidl",
        lines=[{"item_id": milk["id"]}, {"item_id": "does-not-exist"}],
    )

    assert response.status_code == 400
    assert _pid(session, milk) == cart_id
    assert session.get_one(Purchase, cart_id).closed_at is None


def test_naming_another_lists_item_returns_400_and_does_not_touch_it(
    client: TestClient, other_client: TestClient, session: Session
):
    mine = _create_list(client)
    milk = _tap(client, mine["id"], "Leche")
    theirs = other_client.post("/lists", json={"name": "Vecinos"}).json()
    their_bread = _tap(other_client, theirs["id"], "Pan")
    their_cart = _pid(session, their_bread)

    response = _close(
        client,
        mine["id"],
        store="Lidl",
        lines=[{"item_id": milk["id"]}, {"item_id": their_bread["id"], "price": 9.99}],
    )

    assert response.status_code == 400
    fetched = other_client.get(f"/lists/{theirs['id']}/items").json()[0]
    assert fetched["price"] is None
    assert _pid(session, their_bread) == their_cart
    assert session.get_one(Purchase, their_cart).closed_at is None


def test_an_item_already_on_another_ticket_returns_400(client: TestClient):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    bread = _tap(client, lst["id"], "Pan")
    _close(client, lst["id"], store="Lidl", lines=_lines(milk))

    response = _close(client, lst["id"], store="Mercadona", lines=_lines(milk, bread))

    assert response.status_code == 400


def test_a_non_member_cannot_close(client: TestClient, other_client: TestClient):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")

    response = other_client.post(
        f"/lists/{lst['id']}/purchases/close",
        json={"store": "Lidl", "lines": [{"item_id": milk["id"]}]},
    )

    assert response.status_code == 403


def test_a_confirmed_price_is_written_with_the_closes_store(client: TestClient):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")

    line = {"item_id": milk["id"], "price": 1.19, "price_per": "KILOGRAM", "quantity": "2 kg"}
    response = _close(client, lst["id"], store="Lidl", lines=[line])

    assert response.status_code == 200
    fetched = _items_by_name(client, lst["id"])["Leche"]
    assert fetched["price"] == 1.19
    assert fetched["price_per"] == "KILOGRAM"
    assert fetched["price_store"] == "Lidl"
    assert fetched["purchased_quantity"] == "2 kg"


def test_an_unconfirmed_price_clears_the_items_old_figures(client: TestClient):
    lst = _create_list(client)
    milk = _tap(
        client,
        lst["id"],
        "Leche",
        price=2.50,
        price_per="KILOGRAM",
        price_store="Dia",
    )
    assert milk["price"] == 2.50

    response = _close(client, lst["id"], store="Lidl", lines=_lines(milk))

    assert response.status_code == 200
    fetched = _items_by_name(client, lst["id"])["Leche"]
    assert fetched["price"] is None
    assert fetched["price_per"] is None
    assert fetched["price_store"] is None
    assert fetched["purchased"] is True


def test_the_total_may_be_left_unconfirmed(client: TestClient):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")

    response = _close(client, lst["id"], store="Lidl", lines=_lines(milk))

    assert response.status_code == 200
    assert response.json()["total"] is None


def test_new_items_are_born_purchased_on_the_ticket(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")

    response = _close(
        client,
        lst["id"],
        store="Lidl",
        lines=_lines(milk),
        new_items=[
            {"name": "Chocolate negro", "price": 3.18, "quantity": "2"},
            {"name": "Pilas"},
        ],
    )

    assert response.status_code == 200
    trip_id = response.json()["id"]
    fetched = _items_by_name(client, lst["id"])
    choc = fetched["Chocolate negro"]
    assert choc["purchased"] is True
    assert choc["price"] == 3.18
    assert choc["price_store"] == "Lidl"
    assert choc["purchased_quantity"] == "2"
    assert choc["quantity"] is None
    assert _pid(session, choc) == trip_id
    pilas = fetched["Pilas"]
    assert pilas["purchased"] is True
    assert pilas["price"] is None
    assert pilas["price_store"] is None
    assert _pid(session, pilas) == trip_id


def test_closing_registers_the_store_for_the_list(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")

    _close(client, lst["id"], store="Lidl", lines=_lines(milk))

    keys = session.exec(select(ListStore.store_key).where(ListStore.list_id == lst["id"])).all()
    assert "lidl" in keys


def test_closing_bumps_the_lists_updated_at(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    row = session.get_one(List, lst["id"])
    row.updated_at = datetime(2026, 1, 1, tzinfo=UTC)
    session.add(row)
    session.commit()

    response = _close(client, lst["id"], store="Lidl", lines=_lines(milk))

    assert response.status_code == 200
    session.expire_all()
    assert session.get_one(List, lst["id"]).updated_at > datetime(2026, 1, 1, tzinfo=UTC)


def test_closing_makes_purchase_ends_at_the_close_time_not_the_tear_off(client: TestClient):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")

    closed = _close(client, lst["id"], store="Lidl", lines=_lines(milk)).json()

    fetched = _items_by_name(client, lst["id"])["Leche"]
    assert fetched["purchase_ends_at"] == closed["closed_at"]
    assert fetched["purchase_ends_at"] != closed["tears_off_at"]


def test_closing_sends_no_push(client: TestClient):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")

    with patch("app.services.push.notify_list_change") as notify:
        response = _close(
            client,
            lst["id"],
            store="Lidl",
            lines=_lines(milk),
            new_items=[{"name": "Chocolate negro", "price": 3.18}],
        )

    assert response.status_code == 200
    notify.assert_not_called()


def _post_raw_json(client: TestClient, url: str, body: str):
    return client.post(url, content=body.encode(), headers={"content-type": "application/json"})


def test_a_nan_or_infinite_total_is_rejected(client: TestClient):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")

    for bad in ("NaN", "Infinity"):
        body = f'{{"store": "Lidl", "total": {bad}, "lines": [{{"item_id": "{milk["id"]}"}}]}}'
        response = _post_raw_json(client, f"/lists/{lst['id']}/purchases/close", body)
        assert response.status_code == 422, bad


def test_a_line_with_a_nan_price_is_rejected(client: TestClient):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")

    body = json.dumps({"store": "Lidl", "lines": [{"item_id": milk["id"], "price": float("nan")}]})
    response = _post_raw_json(client, f"/lists/{lst['id']}/purchases/close", body)

    assert response.status_code == 422
    assert _items_by_name(client, lst["id"])["Leche"]["price"] is None


def test_a_negative_price_or_total_is_rejected(client: TestClient):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")

    for body in (
        {"store": "Lidl", "total": -1.0, "lines": _lines(milk)},
        {"store": "Lidl", "lines": [{"item_id": milk["id"], "price": -5.0}]},
        {"store": "Lidl", "lines": _lines(milk), "new_items": [{"name": "Choc", "price": -3.0}]},
    ):
        response = client.post(f"/lists/{lst['id']}/purchases/close", json=body)
        assert response.status_code == 422, body
    fetched = _items_by_name(client, lst["id"])
    assert fetched["Leche"]["price"] is None
    assert "Choc" not in fetched


def test_a_unit_without_an_amount_is_rejected(client: TestClient):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")

    for body in (
        {"store": "Lidl", "lines": [{"item_id": milk["id"], "price_per": "KILOGRAM"}]},
        {
            "store": "Lidl",
            "lines": _lines(milk),
            "new_items": [{"name": "Queso", "price_per": "KILOGRAM"}],
        },
    ):
        response = client.post(f"/lists/{lst['id']}/purchases/close", json=body)
        assert response.status_code == 422, body
    assert "Queso" not in _items_by_name(client, lst["id"])


def test_a_missing_empty_or_absurdly_long_store_is_rejected(client: TestClient):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")

    for body in (
        {"lines": _lines(milk)},
        {"store": "", "lines": _lines(milk)},
        {"store": "x" * 101, "lines": _lines(milk)},
    ):
        response = client.post(f"/lists/{lst['id']}/purchases/close", json=body)
        assert response.status_code == 422, body


def test_a_close_with_too_many_lines_is_rejected(client: TestClient):
    lst = _create_list(client)
    _tap(client, lst["id"], "Leche")

    response = _close(
        client,
        lst["id"],
        store="Lidl",
        lines=[{"item_id": f"item-{i}"} for i in range(201)],
    )

    assert response.status_code == 422


def _page(client: TestClient, list_id: str, **params):
    return client.get(f"/lists/{list_id}/purchases", params=params)


def _backdate_close(session: Session, trip_id: str, days_ago: int) -> None:
    trip = session.get_one(Purchase, trip_id)
    trip.closed_at = datetime.now(UTC) - timedelta(days=days_ago)
    session.add(trip)
    session.commit()


def test_the_page_lists_settled_trips_newest_first_and_leaves_the_open_cart_out(
    client: TestClient, session: Session
):
    lst = _create_list(client)
    forgotten = _tap(client, lst["id"], "Aceitunas")
    torn_id = _tear_off(session, forgotten, days_ago=5)
    milk = _tap(client, lst["id"], "Leche")
    older = _close(client, lst["id"], store="Lidl", total=14.60, lines=_lines(milk)).json()
    _backdate_close(session, older["id"], days_ago=2)
    bread = _tap(client, lst["id"], "Pan")
    newer = _close(client, lst["id"], store="Mercadona", lines=_lines(bread)).json()
    _backdate_close(session, newer["id"], days_ago=1)
    _tap(client, lst["id"], "Aceite")

    response = _page(client, lst["id"])

    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 3
    assert [p["id"] for p in body["purchases"]] == [newer["id"], older["id"], torn_id]
    proto = body["purchases"][2]
    assert proto["closed_at"] is None
    assert proto["store"] is None
    assert proto["total"] is None
    assert proto["line_count"] == 1


def test_the_page_sums_a_provisional_items_total_from_priced_proto_lines(
    client: TestClient, session: Session
):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche", quantity="12 ud")
    coffee = _tap(client, lst["id"], "Cafe", quantity="1 ud")
    torn_id = _tear_off(session, milk, days_ago=2)
    for item, price in ((milk, 1.90), (coffee, 3.29)):
        row = session.get_one(ListItem, item["id"])
        row.price = price
        row.price_per = None
        session.add(row)
    session.commit()

    body = _page(client, lst["id"]).json()

    (proto,) = [p for p in body["purchases"] if p["id"] == torn_id]
    assert proto["closed_at"] is None
    assert proto["total"] is None
    assert proto["items_total"] == 26.09


def test_items_total_uses_the_purchased_quantity_when_set(client: TestClient, session: Session):
    lst = _create_list(client)
    tray = _tap(client, lst["id"], "Solomillo", quantity="1 kg")
    torn_id = _tear_off(session, tray, days_ago=2)
    row = session.get_one(ListItem, tray["id"])
    row.purchased_quantity = "0.636 kg"
    row.price = 12.50
    row.price_per = "KILOGRAM"
    session.add(row)
    session.commit()

    body = _page(client, lst["id"]).json()

    (proto,) = [p for p in body["purchases"] if p["id"] == torn_id]
    assert proto["items_total"] == 7.95


def test_the_page_leaves_items_total_null_when_no_line_is_priced(
    client: TestClient, session: Session
):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    torn_id = _tear_off(session, milk, days_ago=2)

    body = _page(client, lst["id"]).json()

    (proto,) = [p for p in body["purchases"] if p["id"] == torn_id]
    assert proto["items_total"] is None


def test_the_page_carries_each_trips_lines_only_when_asked(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    bread = _tap(client, lst["id"], "Pan")
    ticket = _close(client, lst["id"], store="Lidl", lines=_lines(milk, bread)).json()
    _backdate_close(session, ticket["id"], days_ago=1)
    manual = client.post(
        f"/lists/{lst['id']}/purchases/manual",
        json={"date": (_today_in_madrid() - timedelta(days=3)).isoformat(), "store": "Bar"},
    ).json()

    plain = _page(client, lst["id"]).json()
    assert all(p["items"] is None for p in plain["purchases"])

    body = _page(client, lst["id"], include_items=True).json()
    by_id = {p["id"]: p for p in body["purchases"]}
    per_trip = client.get(f"/lists/{lst['id']}/purchases/{ticket['id']}/items").json()
    assert {line["purchase_store"] for line in per_trip} == {"Lidl"}
    assert by_id[ticket["id"]]["items"] == per_trip
    assert by_id[manual["id"]]["items"] == []


def test_trips_sharing_a_boundary_tie_break_on_id(client: TestClient, session: Session):
    lst = _create_list(client)
    instant = datetime(2026, 7, 1, 12, 0, 0, tzinfo=UTC)
    boundary = datetime(2026, 7, 1, 22, 0, 0, tzinfo=UTC)
    for trip_id in ("trip-a", "trip-b"):
        session.add(
            Purchase(
                id=trip_id,
                list_id=lst["id"],
                opened_at=instant,
                tears_off_at=boundary,
                closed_at=instant,
                store="Lidl",
            )
        )
    session.commit()

    body = _page(client, lst["id"]).json()

    assert [p["id"] for p in body["purchases"]] == ["trip-b", "trip-a"]


def test_the_page_is_a_window_and_the_total_is_the_whole_list(client: TestClient, session: Session):
    lst = _create_list(client)
    for day, name in enumerate(["Leche", "Pan", "Aceite"], start=1):
        item = _tap(client, lst["id"], name)
        ticket = _close(client, lst["id"], store="Lidl", lines=_lines(item)).json()
        _backdate_close(session, ticket["id"], days_ago=day)

    first = _page(client, lst["id"], limit=2).json()
    assert first["total"] == 3
    assert len(first["purchases"]) == 2

    second = _page(client, lst["id"], offset=2, limit=2).json()
    assert second["total"] == 3
    assert len(second["purchases"]) == 1
    assert second["purchases"][0]["id"] not in {p["id"] for p in first["purchases"]}


def test_the_page_rejects_absurd_windows(client: TestClient):
    lst = _create_list(client)

    assert _page(client, lst["id"], limit=0).status_code == 422
    assert _page(client, lst["id"], limit=101).status_code == 422
    assert _page(client, lst["id"], offset=-1).status_code == 422


def test_a_ticket_emptied_by_an_unpurchase_counts_zero_lines(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    ticket = _close(client, lst["id"], store="Lidl", total=3.20, lines=_lines(milk)).json()
    undo = client.patch(f"/lists/{lst['id']}/items/{milk['id']}", json={"purchased": False})
    assert undo.status_code == 200

    body = _page(client, lst["id"]).json()

    (row,) = [p for p in body["purchases"] if p["id"] == ticket["id"]]
    assert row["line_count"] == 0


def test_has_receipt_reflects_a_linked_scan(client: TestClient, session: Session, user):
    from app.db.models import ReceiptScan

    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    scanned = _close(client, lst["id"], store="Lidl", lines=_lines(milk)).json()
    bread = _tap(client, lst["id"], "Pan")
    unscanned = _close(client, lst["id"], store="Dia", lines=_lines(bread)).json()
    session.add(ReceiptScan(list_id=lst["id"], scanned_by=user.id, purchase_id=scanned["id"]))
    session.add(ReceiptScan(list_id=lst["id"], scanned_by=user.id, purchase_id=scanned["id"]))
    session.add(ReceiptScan(list_id=lst["id"], scanned_by=user.id, purchase_id=None))
    session.commit()

    by_id = {p["id"]: p for p in _page(client, lst["id"]).json()["purchases"]}

    assert by_id[scanned["id"]]["has_receipt"] is True
    assert by_id[unscanned["id"]]["has_receipt"] is False


def test_each_trip_carries_its_latest_stored_receipt(client: TestClient, session: Session, user):
    lst = _create_list(client)
    trips = {
        name: _close(
            client, lst["id"], store=name, lines=_lines(_tap(client, lst["id"], name))
        ).json()["id"]
        for name in ("Lidl", "Dia", "Eroski")
    }

    def scan(scan_id: str, trip: str, day: int, **file):
        session.add(
            ReceiptScan(
                id=scan_id,
                list_id=lst["id"],
                scanned_by=user.id,
                purchase_id=trips[trip],
                created_at=datetime(2026, 7, day, tzinfo=UTC),
                **file,
            )
        )

    scan("newest-file", "Lidl", 2, file_path="b", file_content_type="application/pdf", file_pages=3)
    scan("older-file", "Lidl", 1, file_path="a", file_content_type="image/jpeg")
    scan("no-file", "Lidl", 3)
    scan("never-stored", "Dia", 1)
    session.commit()

    by_id = {p["id"]: p for p in _page(client, lst["id"]).json()["purchases"]}

    assert by_id[trips["Lidl"]]["receipt"] == {
        "scan_id": "newest-file",
        "content_type": "application/pdf",
        "pages": 3,
    }
    assert by_id[trips["Dia"]]["has_receipt"] is True
    assert by_id[trips["Dia"]]["receipt"] is None
    assert by_id[trips["Eroski"]]["receipt"] is None


def test_a_non_member_cannot_read_the_page(client: TestClient, other_client: TestClient):
    lst = _create_list(client)

    assert other_client.get(f"/lists/{lst['id']}/purchases").status_code == 403


def test_a_tickets_lines_come_in_tap_order_with_the_boundary_stamped(
    client: TestClient, session: Session
):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    bread = _tap(client, lst["id"], "Pan")
    now = datetime.now(UTC)
    session.get_one(ListItem, bread["id"]).purchased_at = now - timedelta(hours=2)
    session.get_one(ListItem, milk["id"]).purchased_at = now - timedelta(hours=1)
    session.commit()
    ticket = _close(client, lst["id"], store="Lidl", lines=_lines(milk, bread)).json()

    response = client.get(f"/lists/{lst['id']}/purchases/{ticket['id']}/items")

    assert response.status_code == 200
    lines = response.json()
    assert [line["name"] for line in lines] == ["Pan", "Leche"]
    for line in lines:
        assert line["purchase_id"] == ticket["id"]
        assert line["purchase_ends_at"] == ticket["closed_at"]
        assert line["purchase_store"] == "Lidl"


def test_an_open_carts_lines_are_readable_too(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    cart_id = _pid(session, milk)

    lines = client.get(f"/lists/{lst['id']}/purchases/{cart_id}/items").json()

    assert [line["name"] for line in lines] == ["Leche"]
    ends_at = datetime.fromisoformat(lines[0]["purchase_ends_at"])
    assert ends_at > datetime.now(UTC)


def test_another_lists_ticket_reads_as_not_found(
    client: TestClient, other_client: TestClient, session: Session
):
    mine = _create_list(client)
    theirs = other_client.post("/lists", json={"name": "Vecinos"}).json()
    their_bread = _tap(other_client, theirs["id"], "Pan")
    their_cart = _pid(session, their_bread)

    assert client.get(f"/lists/{mine['id']}/purchases/{their_cart}/items").status_code == 404
    assert client.get(f"/lists/{mine['id']}/purchases/no-such-trip/items").status_code == 404


def test_a_non_member_cannot_read_a_tickets_lines(
    client: TestClient, other_client: TestClient, session: Session
):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    cart_id = _pid(session, milk)

    response = other_client.get(f"/lists/{lst['id']}/purchases/{cart_id}/items")

    assert response.status_code == 403


def _rebuy(client: TestClient, list_id: str, purchase_id: str, item_id: str):
    return client.post(f"/lists/{list_id}/purchases/{purchase_id}/items/{item_id}/rebuy")


def _pending(client: TestClient, list_id: str) -> list[dict]:
    return [i for i in client.get(f"/lists/{list_id}/items").json() if not i["purchased"]]


def test_rebuy_from_a_closed_trip_creates_a_fresh_pending_line(
    client: TestClient, session: Session
):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    ticket = _close(
        client,
        lst["id"],
        store="Lidl",
        lines=[{"item_id": milk["id"], "quantity": "2 L"}],
    ).json()

    response = _rebuy(client, lst["id"], ticket["id"], milk["id"])

    assert response.status_code == 201
    fresh = response.json()
    assert fresh["id"] != milk["id"]
    assert fresh["name"] == "Leche"
    assert fresh["purchased"] is False
    assert fresh["purchased_at"] is None
    assert fresh["purchase_id"] is None
    assert fresh["quantity"] == "2 L"
    assert fresh["stores"] == ["Lidl"]
    assert _pid(session, milk) == ticket["id"]


def test_rebuy_of_a_weighed_line_says_it_was_bought_by_weight(client: TestClient):
    lst = _create_list(client)
    chicken = _tap(client, lst["id"], "Pollo")
    line = {"item_id": chicken["id"], "price": 7.5, "price_per": "KILOGRAM"}
    ticket = _close(client, lst["id"], store="Lidl", lines=[line]).json()

    response = _rebuy(client, lst["id"], ticket["id"], chicken["id"])

    assert response.status_code == 201
    assert response.json()["bought_by_weight"] is True


def test_rebuy_from_the_open_cart_is_refused(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    cart_id = _pid(session, milk)
    assert cart_id is not None

    response = _rebuy(client, lst["id"], cart_id, milk["id"])

    assert response.status_code == 409
    assert len(_pending(client, lst["id"])) == 0


def test_rebuy_of_an_item_not_on_that_purchase_is_not_found(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    bread = _tap(client, lst["id"], "Pan")
    milk_ticket = _close(client, lst["id"], store="Lidl", lines=_lines(milk)).json()
    bread_ticket = _close(client, lst["id"], store="Dia", lines=_lines(bread)).json()

    response = _rebuy(client, lst["id"], milk_ticket["id"], bread["id"])
    assert response.status_code == 404
    assert _rebuy(client, lst["id"], bread_ticket["id"], bread["id"]).status_code == 201


def test_rebuy_with_an_unknown_purchase_is_not_found(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")

    response = _rebuy(client, lst["id"], "no-such-trip", milk["id"])

    assert response.status_code == 404


def test_rebuy_is_idempotent_against_the_pending_list(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    ticket = _close(client, lst["id"], store="Lidl", lines=_lines(milk)).json()

    first = _rebuy(client, lst["id"], ticket["id"], milk["id"])
    assert first.status_code == 201
    second = _rebuy(client, lst["id"], ticket["id"], milk["id"])

    assert second.status_code == 200
    assert second.json()["id"] == first.json()["id"]
    pending = _pending(client, lst["id"])
    assert len([i for i in pending if i["name"] == "Leche"]) == 1


def test_rebuy_matches_a_pending_accent_variant(client: TestClient, session: Session):
    lst = _create_list(client)
    paprika = _tap(client, lst["id"], "Pimentón")
    ticket = _close(client, lst["id"], store="Lidl", lines=_lines(paprika)).json()
    pending = client.post(f"/lists/{lst['id']}/items", json={"name": "pimenton"}).json()

    response = _rebuy(client, lst["id"], ticket["id"], paprika["id"])

    assert response.status_code == 200
    assert response.json()["id"] == pending["id"]


def test_rebuy_prefers_the_lines_own_store_over_the_trips(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    ticket = _close(
        client,
        lst["id"],
        store="Lidl",
        lines=[{"item_id": milk["id"], "price": 1.19}],
    ).json()
    row = session.get_one(ListItem, milk["id"])
    row.price_store = "Dia"
    session.add(row)
    session.commit()

    fresh = _rebuy(client, lst["id"], ticket["id"], milk["id"]).json()

    assert fresh["stores"] == ["Dia"]


def test_rebuy_falls_back_to_the_trip_store(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    ticket = _close(client, lst["id"], store="Mercadona", lines=_lines(milk)).json()
    assert session.get_one(ListItem, milk["id"]).price_store is None

    fresh = _rebuy(client, lst["id"], ticket["id"], milk["id"]).json()

    assert fresh["stores"] == ["Mercadona"]


def test_rebuy_notifies_on_create_but_not_on_the_idempotent_hit(client: TestClient):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    ticket = _close(client, lst["id"], store="Lidl", lines=_lines(milk)).json()

    with patch("app.routers.purchases.notify_list_change") as notify:
        first = _rebuy(client, lst["id"], ticket["id"], milk["id"])
        assert first.status_code == 201
        notify.assert_called_once()

    with patch("app.routers.purchases.notify_list_change") as notify:
        second = _rebuy(client, lst["id"], ticket["id"], milk["id"])
        assert second.status_code == 200
        notify.assert_not_called()


def _manual(client: TestClient, list_id: str, **body):
    if isinstance(body.get("date"), date):
        body["date"] = body["date"].isoformat()
    return client.post(
        f"/lists/{list_id}/purchases/manual",
        json=body,
        headers={"X-Client-Timezone": str(_MADRID)},
    )


def test_a_manual_purchase_is_born_closed_with_no_lines(client: TestClient, session: Session):
    lst = _create_list(client)

    response = _manual(client, lst["id"], store="Lidl", date=_today_in_madrid(), total=23.40)

    assert response.status_code == 200
    body = response.json()
    assert body["closed_at"] is not None
    assert body["store"] == "Lidl"
    assert body["total"] == 23.40
    trip = session.get_one(Purchase, body["id"])
    assert trip.list_id == lst["id"]
    lines = client.get(f"/lists/{lst['id']}/purchases/{body['id']}/items").json()
    assert lines == []
    page = _page(client, lst["id"]).json()
    (row,) = [p for p in page["purchases"] if p["id"] == body["id"]]
    assert row["line_count"] == 0


def test_a_back_dated_manual_purchase_files_under_its_day_not_now(
    client: TestClient, session: Session
):
    lst = _create_list(client)
    week_ago = _today_in_madrid() - timedelta(days=7)
    old = _manual(client, lst["id"], store="Lidl", date=week_ago, total=10.0).json()
    milk = _tap(client, lst["id"], "Leche")
    recent = _close(client, lst["id"], store="Mercadona", lines=_lines(milk)).json()

    body = _page(client, lst["id"]).json()

    ids = [p["id"] for p in body["purchases"]]
    assert ids.index(recent["id"]) < ids.index(old["id"])


def test_a_total_only_manual_save_works_with_no_store(client: TestClient, session: Session):
    lst = _create_list(client)

    response = _manual(client, lst["id"], date=_today_in_madrid(), total=8.75)

    assert response.status_code == 200
    body = response.json()
    assert body["store"] is None
    assert body["total"] == 8.75
    assert body["closed_at"] is not None


def test_a_manual_purchase_with_no_store_and_no_total_is_a_bare_record(
    client: TestClient, session: Session
):
    lst = _create_list(client)

    body = _manual(client, lst["id"], date=_today_in_madrid()).json()

    assert body["store"] is None
    assert body["total"] is None
    assert body["closed_at"] is not None


def test_a_manual_purchases_store_registers_in_the_registry(client: TestClient, session: Session):
    lst = _create_list(client)

    _manual(client, lst["id"], store="Carrefour", date=_today_in_madrid()).json()

    registered = session.exec(select(ListStore).where(ListStore.list_id == lst["id"])).all()
    assert [s.display_name for s in registered] == ["Carrefour"]


def test_a_manual_purchase_without_a_date_is_422(client: TestClient):
    lst = _create_list(client)

    response = client.post(f"/lists/{lst['id']}/purchases/manual", json={"store": "Lidl"})

    assert response.status_code == 422


def test_a_negative_manual_total_is_rejected(client: TestClient):
    lst = _create_list(client)

    response = _manual(client, lst["id"], date=_today_in_madrid(), total=-5.0)

    assert response.status_code == 422


def test_a_future_dated_manual_purchase_is_rejected(client: TestClient):
    lst = _create_list(client)

    response = _manual(client, lst["id"], date=_today_in_madrid() + timedelta(days=1), total=5.0)

    assert response.status_code == 422


def test_a_manual_save_with_a_scan_id_links_the_scan(client: TestClient, session: Session, user):
    from app.db.models import ReceiptScan

    lst = _create_list(client)
    scan = ReceiptScan(list_id=lst["id"], scanned_by=user.id, parsed_lines=[])
    session.add(scan)
    session.commit()

    response = _manual(
        client, lst["id"], store="Lidl", date=_today_in_madrid(), total=23.40, scan_id=scan.id
    )

    assert response.status_code == 200
    session.expire_all()
    assert session.get_one(ReceiptScan, scan.id).purchase_id == response.json()["id"]
    (row,) = _page(client, lst["id"]).json()["purchases"]
    assert row["has_receipt"] is True


def test_a_manual_save_with_an_unknown_scan_id_is_404(client: TestClient, session: Session):
    lst = _create_list(client)

    response = _manual(client, lst["id"], date=_today_in_madrid(), scan_id="no-such-scan")

    assert response.status_code == 404
    assert session.exec(select(Purchase).where(Purchase.list_id == lst["id"])).all() == []


def test_a_manual_save_cannot_move_a_scan_off_its_purchase(
    client: TestClient, session: Session, user
):
    from app.db.models import ReceiptScan

    lst = _create_list(client)
    scan = ReceiptScan(list_id=lst["id"], scanned_by=user.id, parsed_lines=[])
    session.add(scan)
    session.commit()
    first = _manual(client, lst["id"], date=_today_in_madrid(), total=10.0, scan_id=scan.id).json()

    response = _manual(client, lst["id"], date=_today_in_madrid(), total=20.0, scan_id=scan.id)

    assert response.status_code == 409
    session.expire_all()
    assert session.get_one(ReceiptScan, scan.id).purchase_id == first["id"]
    assert len(session.exec(select(Purchase).where(Purchase.list_id == lst["id"])).all()) == 1


def test_a_manual_save_cannot_link_another_lists_scan(client: TestClient, session: Session, user):
    from app.db.models import ReceiptScan

    lst = _create_list(client)
    other = _create_list(client)
    scan = ReceiptScan(list_id=other["id"], scanned_by=user.id, parsed_lines=[])
    session.add(scan)
    session.commit()

    response = _manual(client, lst["id"], date=_today_in_madrid(), scan_id=scan.id)

    assert response.status_code == 404
    session.expire_all()
    assert session.get_one(ReceiptScan, scan.id).purchase_id is None


def test_a_blank_manual_store_reads_back_as_none(client: TestClient, session: Session):
    lst = _create_list(client)

    body = _manual(client, lst["id"], store="   ", date=_today_in_madrid()).json()

    assert body["store"] is None
    registered = session.exec(select(ListStore).where(ListStore.list_id == lst["id"])).all()
    assert registered == []


def test_a_manual_store_is_saved_trimmed(client: TestClient):
    lst = _create_list(client)

    body = _manual(client, lst["id"], store="  Lidl ", date=_today_in_madrid()).json()

    assert body["store"] == "Lidl"


def test_a_manual_purchases_boundary_lands_on_the_clients_day(client: TestClient, session: Session):
    from app.services.trips import tears_off_at_for

    lst = _create_list(client)
    tz = ZoneInfo("Europe/Madrid")
    day = date(2026, 7, 15)

    response = client.post(
        f"/lists/{lst['id']}/purchases/manual",
        json={"store": "Lidl", "date": day.isoformat()},
        headers={"X-Client-Timezone": "Europe/Madrid"},
    )

    assert response.status_code == 200
    trip = session.get_one(Purchase, response.json()["id"])
    expected_open = datetime.combine(day, datetime.min.time(), tzinfo=tz).astimezone(UTC)
    assert trip.opened_at == expected_open
    assert trip.tears_off_at == tears_off_at_for(expected_open, tz)
    assert trip.closed_at == trip.tears_off_at


def _search(client: TestClient, list_id: str, q: str):
    return client.get(f"/lists/{list_id}/purchases/search", params={"q": q})


def test_search_returns_only_matching_lines_with_the_trips_line_count(
    client: TestClient, session: Session
):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche entera")
    bread = _tap(client, lst["id"], "Pan de molde")
    _close(client, lst["id"], store="Mercadona", total=8.13, lines=_lines(milk, bread))
    milk2 = _tap(client, lst["id"], "Leche sin lactosa")
    _close(client, lst["id"], store="Lidl", total=2.0, lines=_lines(milk2))

    results = _search(client, lst["id"], "leche").json()["results"]

    assert len(results) == 2
    by_store = {r["trip"]["store"]: r for r in results}
    merc = by_store["Mercadona"]
    assert [line["name"] for line in merc["lines"]] == ["Leche entera"]
    assert merc["trip"]["line_count"] == 2
    lidl = by_store["Lidl"]
    assert [line["name"] for line in lidl["lines"]] == ["Leche sin lactosa"]
    assert lidl["trip"]["line_count"] == 1


def test_search_ignores_accents(client: TestClient, session: Session):
    lst = _create_list(client)
    paprika = _tap(client, lst["id"], "Pimentón")
    _close(client, lst["id"], store="Mercadona", total=1.5, lines=_lines(paprika))

    for q in ("pimenton", "PIMENTÓN", "piméntón"):
        results = _search(client, lst["id"], q).json()["results"]
        assert [line["name"] for r in results for line in r["lines"]] == ["Pimentón"], q


def test_search_of_only_accent_marks_answers_empty(client: TestClient, session: Session):
    lst = _create_list(client)
    paprika = _tap(client, lst["id"], "Pimentón")
    _close(client, lst["id"], store="Mercadona", total=1.5, lines=_lines(paprika))

    for q in ("́", "#́", "́ #́"):
        assert _search(client, lst["id"], q).json()["results"] == [], repr(q)


def test_search_is_newest_first(client: TestClient, session: Session):
    lst = _create_list(client)
    first = _tap(client, lst["id"], "Leche")
    _close(client, lst["id"], store="Mercadona", total=1.0, lines=_lines(first))
    second = _tap(client, lst["id"], "Leche")
    _close(client, lst["id"], store="Lidl", total=1.0, lines=_lines(second))

    results = _search(client, lst["id"], "leche").json()["results"]

    assert [r["trip"]["store"] for r in results] == ["Lidl", "Mercadona"]


def test_search_store_sigil_matches_by_key_and_is_strict(client: TestClient, session: Session):
    lst = _create_list(client)
    a = _tap(client, lst["id"], "Leche")
    _close(client, lst["id"], store="Mercadona", total=1.0, lines=_lines(a))
    b = _tap(client, lst["id"], "Leche")
    _close(client, lst["id"], store="Lidl", total=1.0, lines=_lines(b))

    results = _search(client, lst["id"], "leche @mercadona").json()["results"]

    assert len(results) == 1
    assert results[0]["trip"]["store"] == "Mercadona"


def test_search_store_sigil_drops_a_store_less_proto(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    _tear_off(session, milk, days_ago=2)

    assert len(_search(client, lst["id"], "leche").json()["results"]) == 1
    assert _search(client, lst["id"], "leche @mercadona").json()["results"] == []


def test_search_excludes_the_open_cart_and_unmatched_trips(client: TestClient, session: Session):
    lst = _create_list(client)
    _tap(client, lst["id"], "Leche fresca")
    pan = _tap(client, lst["id"], "Pan")
    _close(client, lst["id"], store="Lidl", total=1.0, lines=_lines(pan))

    assert _search(client, lst["id"], "leche").json()["results"] == []


def test_search_lines_carry_the_purchase_boundary(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    _close(client, lst["id"], store="Mercadona", total=1.0, lines=_lines(milk))

    line = _search(client, lst["id"], "leche").json()["results"][0]["lines"][0]

    assert line["purchase_ends_at"] is not None
    assert line["purchase_store"] == "Mercadona"
    assert line["purchased"] is True


def _articles(session: Session) -> list[ChainArticleMapping]:
    session.expire_all()
    return list(session.exec(select(ChainArticleMapping)).all())


def test_close_remembers_a_line_article_with_the_corrected_name(
    client: TestClient, session: Session
):
    lst = _create_list(client)
    melon = _tap(client, lst["id"], "Sandía")
    line = {"item_id": melon["id"], "name": "Sandía partida", "article": "03505"}
    assert _close(client, lst["id"], store="Mercadona", lines=[line]).status_code == 200
    [row] = _articles(session)
    assert (row.list_id, row.chain, row.article) == (lst["id"], "mercadona", "03505")
    assert row.item_name == "Sandía partida"


def test_close_remembers_a_new_item_article(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    new = {"name": "Pollo entero", "brand": "Hacendado", "article": "04120"}
    response = _close(client, lst["id"], store="Mercadona", lines=_lines(milk), new_items=[new])
    assert response.status_code == 200
    [row] = _articles(session)
    assert (row.article, row.item_name, row.item_brand) == ("04120", "Pollo entero", "Hacendado")


def test_parse_search_splits_name_brand_stores_and_skips_qty_ean():
    from app.routers.purchases import _parse_search

    assert _parse_search("") == ("", None, [])
    assert _parse_search("   ") == ("", None, [])
    assert _parse_search("  leche   entera  ") == ("leche entera", None, [])
    assert _parse_search("leche #Puleva Eco @El Corte Inglés") == (
        "leche",
        "Puleva Eco",
        ["elcorteingles"],
    )
    assert _parse_search("leche #Puleva extra #Hacendado") == ("leche", "Puleva extra", [])
    assert _parse_search("@Ahorra Más @Ahorramás @Lidl @Mercadona") == (
        "",
        None,
        ["ahorramas", "lidl", "mercadona"],
    )
    assert _parse_search("|8412345678901 leche entera +2 litros @Lidl") == (
        "leche entera",
        None,
        ["lidl"],
    )
    assert _parse_search("+2 bolsas") == ("", None, [])
    assert _parse_search('leche # @ @"   " #"   "') == ("leche", None, [])
    assert _parse_search("@ @Lidl") == ("", None, ["lidl"])
    assert _parse_search('"Leche @ 100%" #"Marca + Bio " @\'Tienda #1\'') == (
        "Leche @ 100%",
        "Marca + Bio",
        ["tienda1"],
    )
    assert _parse_search("'Aceite + Extra' @\"El Corte Inglés\"") == (
        "Aceite + Extra",
        None,
        ["elcorteingles"],
    )


SIX_BY_ONE_AND_A_HALF = {"count": 6, "content": 1.5, "unit": "l", "container": None}


def test_a_close_line_sets_the_format_and_clears_the_old_ean(client: TestClient, session: Session):
    lst = _create_list(client)
    water = _tap(client, lst["id"], "Agua", ean="8410188011111")

    response = _close(
        client,
        lst["id"],
        store="Lidl",
        lines=[{"item_id": water["id"], "pack": SIX_BY_ONE_AND_A_HALF}],
    )

    assert response.status_code == 200
    row = session.get_one(ListItem, water["id"])
    session.refresh(row)
    assert row.pack == SIX_BY_ONE_AND_A_HALF
    assert row.ean is None


def test_a_close_line_without_pack_leaves_the_format(client: TestClient, session: Session):
    lst = _create_list(client)
    water = _tap(client, lst["id"], "Agua", ean="8410188011111")
    client.patch(
        f"/lists/{lst['id']}/items/{water['id']}",
        json={"pack": SIX_BY_ONE_AND_A_HALF, "ean": "8410188011111"},
    )

    _close(client, lst["id"], store="Lidl", lines=_lines(water))

    row = session.get_one(ListItem, water["id"])
    session.refresh(row)
    assert row.pack == SIX_BY_ONE_AND_A_HALF
    assert row.ean == "8410188011111"


def test_a_new_close_item_carries_its_format_and_ean(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")

    _close(
        client,
        lst["id"],
        store="Lidl",
        lines=_lines(milk),
        new_items=[
            {"name": "Agua", "ean": "8410188011128", "pack": SIX_BY_ONE_AND_A_HALF},
        ],
    )

    water = _items_by_name(client, lst["id"])["Agua"]
    assert water["pack"] == SIX_BY_ONE_AND_A_HALF
    assert water["ean"] == "8410188011128"


def _frozen_clock(monkeypatch, instant: datetime) -> None:

    class _FrozenDatetime(datetime):
        @classmethod
        def now(cls, tz=None):
            return instant.astimezone(tz)

    monkeypatch.setattr("app.routers.purchases.datetime", _FrozenDatetime)


def _settled_trip(
    session: Session, list_id: str, trip_id: str, closed_at: datetime, store: str = "Lidl"
) -> Purchase:
    trip = Purchase(
        id=trip_id,
        list_id=list_id,
        opened_at=closed_at - timedelta(hours=1),
        tears_off_at=closed_at + timedelta(hours=12),
        closed_at=closed_at,
        store=store,
    )
    session.add(trip)
    session.commit()
    return trip


def _filed_line(session: Session, trip: Purchase, user, name: str, **fields) -> ListItem:
    line = ListItem(
        list_id=trip.list_id,
        added_by=user.id,
        name=name,
        purchased_at=fields.pop("purchased_at", trip.opened_at),
        purchase_id=trip.id,
        **fields,
    )
    session.add(line)
    session.commit()
    return line


def _scrambled_trip(session: Session, list_id: str, user) -> Purchase:
    closed = datetime.now(UTC) - timedelta(days=1)
    trip = _settled_trip(session, list_id, "trip-scrambled", closed)
    early, late = closed - timedelta(minutes=50), closed - timedelta(minutes=10)
    base = closed - timedelta(days=2)
    _filed_line(session, trip, user, "Calabaza", purchased_at=late, created_at=base + timedelta(1))
    _filed_line(session, trip, user, "Aceite", purchased_at=early, created_at=base + timedelta(3))
    _filed_line(session, trip, user, "Berenjena", purchased_at=late, created_at=base)
    return trip


CART_ORDER = ["Aceite", "Berenjena", "Calabaza"]


def test_the_page_batches_lines_in_cart_order(client: TestClient, session: Session, user):
    lst = _create_list(client)
    trip = _scrambled_trip(session, lst["id"], user)

    body = _page(client, lst["id"], include_items=True).json()

    [summary] = [p for p in body["purchases"] if p["id"] == trip.id]
    assert [line["name"] for line in summary["items"]] == CART_ORDER


def test_a_tickets_lines_tie_break_on_creation(client: TestClient, session: Session, user):
    lst = _create_list(client)
    trip = _scrambled_trip(session, lst["id"], user)

    lines = client.get(f"/lists/{lst['id']}/purchases/{trip.id}/items").json()

    assert [line["name"] for line in lines] == CART_ORDER


def test_search_lines_come_in_cart_order(client: TestClient, session: Session, user):
    lst = _create_list(client)
    _scrambled_trip(session, lst["id"], user)

    [result] = _search(client, lst["id"], "@Lidl").json()["results"]

    assert [line["name"] for line in result["lines"]] == CART_ORDER


def test_batched_and_per_trip_lines_say_whether_the_trip_has_paper(
    client: TestClient, session: Session, user
):
    from app.db.models import ReceiptScan

    lst = _create_list(client)
    closed = datetime.now(UTC) - timedelta(days=1)
    scanned = _settled_trip(session, lst["id"], "trip-scanned", closed)
    bare = _settled_trip(session, lst["id"], "trip-bare", closed - timedelta(days=1))
    _filed_line(session, scanned, user, "Leche")
    _filed_line(session, bare, user, "Pan")
    session.add(ReceiptScan(list_id=lst["id"], scanned_by=user.id, purchase_id=scanned.id))
    session.commit()

    def per_trip(trip_id: str) -> list[bool]:
        lines = client.get(f"/lists/{lst['id']}/purchases/{trip_id}/items").json()
        return [line["purchase_has_receipt"] for line in lines]

    assert per_trip(scanned.id) == [True]
    assert per_trip(bare.id) == [False]
    body = _page(client, lst["id"], include_items=True).json()
    batched = {p["id"]: [i["purchase_has_receipt"] for i in p["items"]] for p in body["purchases"]}
    assert batched == {scanned.id: [True], bare.id: [False]}


def test_search_lines_say_whether_the_trip_has_paper(client: TestClient, session: Session, user):
    from app.db.models import ReceiptScan

    lst = _create_list(client)
    closed = datetime.now(UTC) - timedelta(days=1)
    scanned = _settled_trip(session, lst["id"], "trip-scanned", closed)
    _filed_line(session, scanned, user, "Leche")
    session.add(ReceiptScan(list_id=lst["id"], scanned_by=user.id, purchase_id=scanned.id))
    session.commit()

    [result] = _search(client, lst["id"], "leche").json()["results"]

    assert [line["purchase_has_receipt"] for line in result["lines"]] == [True]


def test_items_total_skips_a_line_whose_price_cannot_apply(
    client: TestClient, session: Session, user
):
    lst = _create_list(client)
    trip = _settled_trip(session, lst["id"], "trip-weighed", datetime.now(UTC) - timedelta(days=1))
    _filed_line(session, trip, user, "Pollo", quantity="2 ud", price=7.5, price_per="KILOGRAM")
    _filed_line(session, trip, user, "Leche", quantity="1 ud", price=1.234)
    _filed_line(session, trip, user, "Pavo", quantity="3 ud", price=9.9, price_per="KILOGRAM")

    [summary] = _page(client, lst["id"]).json()["purchases"]

    assert summary["items_total"] == 1.23


def test_search_by_brand_keeps_only_that_brands_lines(client: TestClient, session: Session, user):
    lst = _create_list(client)
    trip = _settled_trip(session, lst["id"], "trip-brands", datetime.now(UTC) - timedelta(days=1))
    _filed_line(session, trip, user, "Leche", brand="Pascual")
    _filed_line(session, trip, user, "Pan")
    _filed_line(session, trip, user, "Yogur", brand="Hacendado")

    [result] = _search(client, lst["id"], "#Hacendado").json()["results"]

    assert [line["name"] for line in result["lines"]] == ["Yogur"]


def test_search_skips_a_newer_trip_with_no_match(client: TestClient, session: Session, user):
    lst = _create_list(client)
    now = datetime.now(UTC)
    newer = _settled_trip(session, lst["id"], "trip-newer", now - timedelta(days=1))
    older = _settled_trip(session, lst["id"], "trip-older", now - timedelta(days=2))
    _filed_line(session, newer, user, "Pan")
    _filed_line(session, older, user, "Leche")
    from app.db.models import ReceiptScan

    session.add(ReceiptScan(list_id=lst["id"], scanned_by=user.id, purchase_id=older.id))
    session.commit()

    results = _search(client, lst["id"], "leche").json()["results"]

    assert [r["trip"]["id"] for r in results] == [older.id]
    assert results[0]["trip"]["has_receipt"] is False


def test_search_orders_trips_by_boundary_then_id(client: TestClient, session: Session, user):
    lst = _create_list(client)
    now = datetime.now(UTC)
    trips = [
        _settled_trip(session, lst["id"], "trip-a", now - timedelta(days=1)),
        _settled_trip(session, lst["id"], "trip-b", now - timedelta(days=2)),
        _settled_trip(session, lst["id"], "trip-c", now - timedelta(days=2)),
    ]
    for trip in trips:
        _filed_line(session, trip, user, "Leche")

    results = _search(client, lst["id"], "leche").json()["results"]

    assert [r["trip"]["id"] for r in results] == ["trip-a", "trip-c", "trip-b"]


def test_search_never_shows_another_lists_trip(
    client: TestClient, session: Session, user, second_list
):
    lst = _create_list(client)
    elsewhere = _settled_trip(
        session, second_list["id"], "trip-elsewhere", datetime.now(UTC) - timedelta(days=1)
    )
    _filed_line(session, elsewhere, user, "Leche")

    assert _search(client, lst["id"], "leche").json()["results"] == []


def test_search_counts_a_trip_that_closed_this_instant(
    client: TestClient, session: Session, user, monkeypatch
):
    lst = _create_list(client)
    now = datetime.now(UTC)
    _frozen_clock(monkeypatch, now)
    trip = _settled_trip(session, lst["id"], "trip-just-closed", now)
    _filed_line(session, trip, user, "Leche")

    results = _search(client, lst["id"], "leche").json()["results"]

    assert [r["trip"]["id"] for r in results] == [trip.id]


def test_rebuy_carries_the_brand_and_no_format_it_never_had(
    client: TestClient, session: Session, user
):
    lst = _create_list(client)
    trip = _settled_trip(session, lst["id"], "trip-rebuy", datetime.now(UTC) - timedelta(days=1))
    line = _filed_line(session, trip, user, "Leche", brand="Pascual")

    response = _rebuy(client, lst["id"], trip.id, line.id)

    assert response.status_code == 201
    assert response.json()["brand"] == "Pascual"
    fresh = session.get_one(ListItem, response.json()["id"])
    assert fresh.pack_source is None


def test_rebuy_finds_a_pending_line_by_its_ean(client: TestClient, session: Session, user):
    lst = _create_list(client)
    pending = _add(client, lst["id"], "Leche semi", ean="8410188011111")
    trip = _settled_trip(session, lst["id"], "trip-ean", datetime.now(UTC) - timedelta(days=1))
    line = _filed_line(session, trip, user, "Leche Pascual", ean="8410188011111")

    response = _rebuy(client, lst["id"], trip.id, line.id)

    assert response.status_code == 200
    assert response.json()["id"] == pending["id"]


def test_rebuy_does_not_dedupe_on_an_inherited_ean(client: TestClient, session: Session, user):
    lst = _create_list(client)
    history_trip = _settled_trip(
        session, lst["id"], "trip-inherited-ean-history", datetime.now(UTC) - timedelta(days=2)
    )
    _filed_line(session, history_trip, user, "Leche", ean="8410188082498")
    trip = _settled_trip(
        session, lst["id"], "trip-inherited-ean-rebuy", datetime.now(UTC) - timedelta(days=1)
    )
    line = _filed_line(session, trip, user, "Leche")
    pending = _add(client, lst["id"], "Otra cosa", ean="8410188082498")

    response = _rebuy(client, lst["id"], trip.id, line.id)

    assert response.status_code == 201
    assert response.json()["id"] != pending["id"]
    assert response.json()["ean"] == "8410188082498"


def test_rebuy_notifies_who_added_what(client: TestClient, session: Session, user):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    ticket = _close(client, lst["id"], store="Lidl", lines=_lines(milk)).json()

    with patch("app.routers.purchases.notify_list_change") as notify:
        assert _rebuy(client, lst["id"], ticket["id"], milk["id"]).status_code == 201

    [(got_session, got_list, actor, event, name)] = [c.args for c in notify.call_args_list]
    assert isinstance(got_session, Session)
    assert got_list.id == lst["id"]
    assert actor.id == user.id
    assert (event, name) == ("added", "Leche")


def test_a_failed_push_still_rebuys_and_is_logged(client: TestClient):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    ticket = _close(client, lst["id"], store="Lidl", lines=_lines(milk)).json()

    with (
        patch("app.routers.purchases.notify_list_change", side_effect=RuntimeError("down")),
        patch("app.routers.purchases.logger") as logger,
    ):
        response = _rebuy(client, lst["id"], ticket["id"], milk["id"])

    assert response.status_code == 201
    logger.exception.assert_called_once_with("push notification failed for list %s", lst["id"])


def _noon_today() -> datetime:
    return datetime.now(UTC).replace(hour=12, minute=0, second=0, microsecond=0)


def test_a_close_reads_the_future_in_the_clients_zone(client: TestClient, monkeypatch):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    noon = _noon_today()
    _frozen_clock(monkeypatch, noon)

    response = client.post(
        f"/lists/{lst['id']}/purchases/close",
        json={"date": (noon.date() + timedelta(days=1)).isoformat(), "store": "Lidl"}
        | {"lines": _lines(milk)},
        headers={"X-Client-Timezone": "Etc/GMT-14"},
    )

    assert response.status_code == 200


def test_a_manual_purchase_reads_the_future_in_the_clients_zone(client: TestClient, monkeypatch):
    lst = _create_list(client)
    noon = _noon_today()
    _frozen_clock(monkeypatch, noon)

    response = client.post(
        f"/lists/{lst['id']}/purchases/manual",
        json={"date": (noon.date() + timedelta(days=1)).isoformat()},
        headers={"X-Client-Timezone": "Etc/GMT-14"},
    )

    assert response.status_code == 200


def test_a_back_dated_close_opens_at_the_clients_midnight(client: TestClient):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    day = _today_in_madrid() - timedelta(days=3)

    ticket = _close_dated(client, lst["id"], day, store="Lidl", lines=_lines(milk)).json()

    midnight = datetime.combine(day, datetime.min.time(), tzinfo=_MADRID)
    assert datetime.fromisoformat(ticket["opened_at"]) == midnight


def test_a_close_line_with_a_null_format_clears_it(client: TestClient, session: Session):
    lst = _create_list(client)
    water = _tap(client, lst["id"], "Agua")
    row = session.get_one(ListItem, water["id"])
    row.change_pack(SIX_BY_ONE_AND_A_HALF)
    session.add(row)
    session.commit()

    response = _close(
        client, lst["id"], store="Lidl", lines=[{"item_id": water["id"], "pack": None}]
    )

    assert response.status_code == 200
    session.refresh(row)
    assert row.pack is None


def test_a_close_line_article_keeps_the_corrected_brand(client: TestClient, session: Session):
    lst = _create_list(client)
    yogurt = _tap(client, lst["id"], "Yogur")
    line = {"item_id": yogurt["id"], "brand": "Hacendado", "article": "05123"}

    assert _close(client, lst["id"], store="Mercadona", lines=[line]).status_code == 200

    [row] = _articles(session)
    assert (row.item_name, row.item_brand) == ("Yogur", "Hacendado")


def test_a_new_close_item_keeps_its_per_kilo_price_and_no_reduction(
    client: TestClient, session: Session
):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    new = {"name": "Pollo", "quantity": "1,2 kg", "price": 6.5, "price_per": "KILOGRAM"}

    response = _close(client, lst["id"], store="Lidl", lines=_lines(milk), new_items=[new])

    assert response.status_code == 200
    [row] = session.exec(select(ListItem).where(ListItem.name == "Pollo")).all()
    assert row.price_per == "KILOGRAM"
    assert row.price_reduced is False


def test_a_new_close_item_refuses_an_old_price_no_higher_than_the_price(client: TestClient):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    new = {"name": "Pollo", "price": 6.5, "reduced": True, "price_before": 6.5}

    response = _close(client, lst["id"], store="Lidl", lines=_lines(milk), new_items=[new])

    assert response.status_code == 422


def _correct(client: TestClient, list_id: str, purchase_id: str, **body):
    if isinstance(body.get("date"), date):
        body["date"] = body["date"].isoformat()
    return client.patch(
        f"/lists/{list_id}/purchases/{purchase_id}",
        json=body,
        headers={"X-Client-Timezone": str(_MADRID)},
    )


def _row(session: Session, item: dict) -> ListItem:
    row = session.get_one(ListItem, item["id"])
    session.refresh(row)
    return row


def _aware(instant: datetime | None) -> datetime:
    assert instant is not None
    return instant if instant.tzinfo else instant.replace(tzinfo=UTC)


def _local(instant: datetime | None) -> datetime:
    return _aware(instant).astimezone(_MADRID)


def _local_midnight(day: date) -> datetime:
    return datetime(day.year, day.month, day.day, tzinfo=_MADRID)


def test_correcting_the_total_changes_only_the_total(client: TestClient):
    lst = _create_list(client)
    made = _manual(client, lst["id"], store="Lidl", date=_today_in_madrid(), total=10.0).json()

    response = _correct(client, lst["id"], made["id"], total=12.5)

    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 12.5
    assert body["store"] == "Lidl"
    assert body["opened_at"] == made["opened_at"]


def test_correcting_the_store_registers_it_and_moves_matching_line_prices(
    client: TestClient, session: Session
):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    bread = _tap(client, lst["id"], "Pan")
    trip = _close(
        client,
        lst["id"],
        store="Lidl",
        lines=[{"item_id": milk["id"], "price": 1.0}, {"item_id": bread["id"], "price": 2.0}],
    ).json()
    bread_row = _row(session, bread)
    bread_row.price_store = "Aldi"
    session.add(bread_row)
    session.commit()

    response = _correct(client, lst["id"], trip["id"], store="Mercadona")

    assert response.status_code == 200
    assert response.json()["store"] == "Mercadona"
    assert _row(session, milk).price_store == "Mercadona"
    assert _row(session, bread).price_store == "Aldi"
    keys = session.exec(select(ListStore.store_key).where(ListStore.list_id == lst["id"])).all()
    assert "mercadona" in keys


def test_a_store_differing_only_in_spelling_drags_the_lines(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    trip = _close(
        client, lst["id"], store="lidl", lines=[{"item_id": milk["id"], "price": 1.0}]
    ).json()

    corrected = _correct(client, lst["id"], trip["id"], store="LIDL ").json()

    assert _row(session, milk).price_store == "LIDL"
    assert corrected["store"] == "LIDL"


def test_clearing_the_store_leaves_line_prices_alone(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    trip = _close(
        client, lst["id"], store="Lidl", lines=[{"item_id": milk["id"], "price": 1.0}]
    ).json()

    response = _correct(client, lst["id"], trip["id"], store="  ")

    assert response.json()["store"] is None
    assert _row(session, milk).price_store == "Lidl"


def test_a_total_cannot_be_cleared_once_set(client: TestClient, session: Session):
    lst = _create_list(client)
    made = _manual(client, lst["id"], date=_today_in_madrid(), total=10.0).json()

    response = _correct(client, lst["id"], made["id"], total=None)

    assert response.status_code == 422
    assert response.json()["detail"] == "A purchase total cannot be cleared"
    row = session.get_one(Purchase, made["id"])
    session.refresh(row)
    assert row.total == 10.0


def test_a_purchase_without_a_total_may_gain_one(client: TestClient):
    lst = _create_list(client)
    made = _manual(client, lst["id"], date=_today_in_madrid()).json()

    response = _correct(client, lst["id"], made["id"], total=4.0)

    assert response.status_code == 200
    assert response.json()["total"] == 4.0


def test_a_bad_total_is_rejected(client: TestClient):
    lst = _create_list(client)
    made = _manual(client, lst["id"], date=_today_in_madrid(), total=10.0).json()

    assert _correct(client, lst["id"], made["id"], total=-1).status_code == 422


def test_moving_the_date_shifts_the_trip_and_its_lines_by_whole_days(
    client: TestClient, session: Session
):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    old_day = _today_in_madrid() - timedelta(days=40)
    trip = _close_dated(client, lst["id"], old_day, store="Lidl", lines=_lines(milk)).json()
    before = _row(session, milk)
    old_bought = _local(before.purchased_at)
    old_updated = before.updated_at
    row = session.get_one(Purchase, trip["id"])
    old_closed = _local(row.closed_at)
    new_day = old_day - timedelta(days=5)

    response = _correct(client, lst["id"], trip["id"], date=new_day)

    assert response.status_code == 200
    session.refresh(row)
    assert _local(row.opened_at) == _local_midnight(new_day)
    assert _local(row.tears_off_at) == _local_midnight(new_day + timedelta(days=1))
    closed = _local(row.closed_at)
    assert closed.date() == old_closed.date() - timedelta(days=5)
    assert closed.time() == old_closed.time()
    after = _row(session, milk)
    bought = _local(after.purchased_at)
    assert bought.date() == old_bought.date() - timedelta(days=5)
    assert bought.time() == old_bought.time()
    assert after.updated_at == old_updated


def test_moving_the_date_across_dst_keeps_the_local_hour(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    year = _today_in_madrid().year - 1
    trip = _close_dated(
        client, lst["id"], date(year, 3, 20), store="Lidl", lines=_lines(milk)
    ).json()
    row = _row(session, milk)
    row.purchased_at = datetime(year, 3, 20, 18, 30, tzinfo=_MADRID).astimezone(UTC)
    session.add(row)
    session.commit()

    response = _correct(client, lst["id"], trip["id"], date=date(year, 4, 2))

    assert response.status_code == 200
    bought = _local(_row(session, milk).purchased_at)
    assert (bought.date(), bought.hour, bought.minute) == (date(year, 4, 2), 18, 30)
    purchase = session.get_one(Purchase, trip["id"])
    session.refresh(purchase)
    assert _local(purchase.opened_at) == _local_midnight(date(year, 4, 2))


def test_moving_a_purchase_to_today_never_lands_in_the_future(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    yesterday = _today_in_madrid() - timedelta(days=1)
    trip = _close_dated(client, lst["id"], yesterday, store="Lidl", lines=_lines(milk)).json()
    row = _row(session, milk)
    row.purchased_at = datetime(
        yesterday.year, yesterday.month, yesterday.day, 23, 50, tzinfo=_MADRID
    ).astimezone(UTC)
    session.add(row)
    session.commit()

    response = _correct(client, lst["id"], trip["id"], date=_today_in_madrid())

    now = datetime.now(UTC)
    assert response.status_code == 200
    purchase = session.get_one(Purchase, trip["id"])
    session.refresh(purchase)
    assert purchase.closed_at is not None
    assert _aware(purchase.closed_at) <= now
    assert _aware(_row(session, milk).purchased_at) <= now
    assert _local(purchase.opened_at) == _local_midnight(_today_in_madrid())


def test_an_undated_close_moved_to_today_never_opens_in_the_future(
    client: TestClient, session: Session
):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    trip_id = _close(client, lst["id"], store="Lidl", lines=_lines(milk)).json()["id"]
    yesterday = _today_in_madrid() - timedelta(days=1)
    late = datetime(yesterday.year, yesterday.month, yesterday.day, 23, 58, tzinfo=_MADRID)
    purchase = session.get_one(Purchase, trip_id)
    purchase.opened_at = late.astimezone(UTC)
    purchase.closed_at = (late + timedelta(minutes=1)).astimezone(UTC)
    purchase.tears_off_at = _local_midnight(_today_in_madrid()).astimezone(UTC)
    session.add(purchase)
    row = _row(session, milk)
    row.purchased_at = late.astimezone(UTC)
    session.add(row)
    session.commit()

    response = _correct(client, lst["id"], trip_id, date=_today_in_madrid())

    assert response.status_code == 200
    session.refresh(purchase)
    assert _aware(purchase.opened_at) <= datetime.now(UTC)
    assert _aware(purchase.opened_at) <= _aware(purchase.closed_at)


def test_a_date_move_follows_the_clients_zone_not_the_servers(client: TestClient, session: Session):
    auckland = ZoneInfo("Pacific/Auckland")
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    trip_id = _close(client, lst["id"], store="Lidl", lines=_lines(milk)).json()["id"]
    day = datetime.now(auckland).date() - timedelta(days=10)
    morning = datetime(day.year, day.month, day.day, 9, 0, tzinfo=auckland)
    purchase = session.get_one(Purchase, trip_id)
    purchase.opened_at = morning.astimezone(UTC)
    purchase.closed_at = (morning + timedelta(hours=1)).astimezone(UTC)
    purchase.tears_off_at = (
        datetime(day.year, day.month, day.day, tzinfo=auckland) + timedelta(days=1)
    ).astimezone(UTC)
    session.add(purchase)
    row = _row(session, milk)
    row.purchased_at = (morning + timedelta(minutes=30)).astimezone(UTC)
    session.add(row)
    session.commit()
    new_day = day - timedelta(days=3)

    response = client.patch(
        f"/lists/{lst['id']}/purchases/{trip_id}",
        json={"date": new_day.isoformat()},
        headers={"X-Client-Timezone": "Pacific/Auckland"},
    )

    assert response.status_code == 200
    session.refresh(purchase)

    def there(instant: datetime | None) -> tuple[int, ...]:
        return tuple(_aware(instant).astimezone(auckland).timetuple()[:5])

    ymd = (new_day.year, new_day.month, new_day.day)
    assert there(purchase.opened_at) == (*ymd, 9, 0)
    assert there(purchase.closed_at) == (*ymd, 10, 0)
    next_day = new_day + timedelta(days=1)
    assert there(purchase.tears_off_at) == (next_day.year, next_day.month, next_day.day, 0, 0)
    assert there(_row(session, milk).purchased_at) == (*ymd, 9, 30)


def test_a_null_date_changes_nothing(client: TestClient):
    lst = _create_list(client)
    made = _manual(client, lst["id"], date=_today_in_madrid(), total=10.0).json()

    response = _correct(client, lst["id"], made["id"], date=None)

    assert response.status_code == 200
    assert response.json()["opened_at"] == made["opened_at"]


def test_a_future_date_is_rejected(client: TestClient):
    lst = _create_list(client)
    made = _manual(client, lst["id"], date=_today_in_madrid()).json()

    tomorrow = _today_in_madrid() + timedelta(days=1)
    response = _correct(client, lst["id"], made["id"], date=tomorrow)
    assert response.status_code == 422
    assert response.json()["detail"] == "A purchase cannot be dated in the future"


def test_an_open_trip_cannot_be_corrected(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    cart = _pid(session, milk)
    assert cart is not None

    response = _correct(client, lst["id"], cart, total=3)
    assert response.status_code == 409
    assert response.json()["detail"] == "Purchase is still open"


def test_a_manual_purchase_of_today_can_be_corrected_before_its_midnight(client: TestClient):
    lst = _create_list(client)
    made = _manual(client, lst["id"], date=_today_in_madrid(), total=10.0).json()
    assert _aware(datetime.fromisoformat(made["closed_at"])) > datetime.now(UTC)

    response = _correct(client, lst["id"], made["id"], total=11)

    assert response.status_code == 200
    assert response.json()["total"] == 11


def test_a_purchase_of_another_list_is_not_found(client: TestClient):
    mine = _create_list(client)
    other = _create_list(client)
    made = _manual(client, mine["id"], date=_today_in_madrid()).json()

    response = _correct(client, other["id"], made["id"], total=3)
    assert response.status_code == 404
    assert response.json()["detail"] == "Purchase not found"


def test_a_non_member_cannot_correct(client: TestClient, other_client: TestClient):
    lst = _create_list(client)
    made = _manual(client, lst["id"], date=_today_in_madrid()).json()

    assert _correct(other_client, lst["id"], made["id"], total=3).status_code == 403


def test_correcting_bumps_the_lists_updated_at_and_sends_no_push(
    client: TestClient, session: Session
):
    lst = _create_list(client)
    made = _manual(client, lst["id"], date=_today_in_madrid(), total=10.0).json()
    row = session.get_one(List, lst["id"])
    session.refresh(row)
    before = row.updated_at

    with patch("app.routers.purchases.notify_list_change") as notify:
        response = _correct(client, lst["id"], made["id"], total=11.0)

    assert response.status_code == 200
    session.refresh(row)
    assert row.updated_at > before
    notify.assert_not_called()


def test_an_empty_body_changes_nothing(client: TestClient):
    lst = _create_list(client)
    made = _manual(client, lst["id"], store="Lidl", date=_today_in_madrid(), total=10.0).json()

    response = _correct(client, lst["id"], made["id"])

    assert response.status_code == 200
    body = response.json()
    for key in ("store", "total", "opened_at", "tears_off_at", "closed_at"):
        assert body[key] == made[key]


def _delete(client: TestClient, list_id: str, purchase_id: str):
    return client.delete(f"/lists/{list_id}/purchases/{purchase_id}")


def _trip_ids(client: TestClient, list_id: str) -> list[str]:
    return [p["id"] for p in _page(client, list_id).json()["purchases"]]


def test_deleting_a_purchase_takes_its_lines_and_leaves_the_rest(
    client: TestClient, session: Session, foreign_keys_enforced
):
    lst = _create_list(client)
    kept_line = _tap(client, lst["id"], "Pan")
    kept = _close(client, lst["id"], store="Dia", total=1.0, lines=_lines(kept_line)).json()
    milk = _tap(client, lst["id"], "Leche")
    eggs = _tap(client, lst["id"], "Huevos")
    gone = _close(client, lst["id"], store="Lidl", total=5.0, lines=_lines(milk, eggs)).json()
    pending = _add(client, lst["id"], "Arroz")
    in_cart = _tap(client, lst["id"], "Café")

    response = _delete(client, lst["id"], gone["id"])

    assert response.status_code == 204
    assert response.content == b""
    session.expire_all()
    assert session.get(Purchase, gone["id"]) is None
    assert session.get(ListItem, milk["id"]) is None
    assert session.get(ListItem, eggs["id"]) is None
    assert _trip_ids(client, lst["id"]) == [kept["id"]]
    assert session.get_one(ListItem, kept_line["id"]).purchase_id == kept["id"]
    assert session.get_one(ListItem, pending["id"]).purchased_at is None
    assert session.get_one(ListItem, in_cart["id"]).purchase_id is not None


def test_a_deleted_purchases_prices_leave_the_price_history(client: TestClient):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    made = _close(
        client, lst["id"], store="Lidl", total=0.9, lines=[{"item_id": milk["id"], "price": 0.9}]
    ).json()
    pending = _add(client, lst["id"], "Leche")
    prices = f"/lists/{lst['id']}/items/{pending['id']}/prices"
    assert [e["amount"] for e in client.get(prices).json()["entries"]] == [0.9]

    assert _delete(client, lst["id"], made["id"]).status_code == 204

    assert client.get(prices).json()["entries"] == []


def test_deleting_a_purchase_keeps_its_scan_and_file_unlinked(
    client: TestClient, session: Session, user, foreign_keys_enforced
):
    lst = _create_list(client)
    made = _manual(client, lst["id"], date=_today_in_madrid(), total=10.0).json()
    other = _manual(client, lst["id"], date=_today_in_madrid(), total=2.0).json()
    applied_at = datetime.now(UTC)
    scan = ReceiptScan(
        list_id=lst["id"],
        scanned_by=user.id,
        purchase_id=made["id"],
        file_path="receipts/x/y.jpg",
        applied_at=applied_at,
    )
    other_scan = ReceiptScan(list_id=lst["id"], scanned_by=user.id, purchase_id=other["id"])
    session.add_all([scan, other_scan])
    session.commit()
    scan_id, other_scan_id = scan.id, other_scan.id

    assert _delete(client, lst["id"], made["id"]).status_code == 204

    session.expire_all()
    row = session.get_one(ReceiptScan, scan_id)
    assert row.purchase_id is None
    assert row.file_path == "receipts/x/y.jpg"
    assert _aware(row.applied_at) == applied_at
    assert session.get_one(ReceiptScan, other_scan_id).purchase_id == other["id"]


def test_an_empty_purchase_of_today_without_a_store_can_be_deleted(client: TestClient):
    lst = _create_list(client)
    made = _manual(client, lst["id"], date=_today_in_madrid()).json()
    assert _aware(datetime.fromisoformat(made["closed_at"])) > datetime.now(UTC)

    assert _delete(client, lst["id"], made["id"]).status_code == 204

    assert _trip_ids(client, lst["id"]) == []
    assert _delete(client, lst["id"], made["id"]).status_code == 404


def test_an_open_trip_cannot_be_deleted(client: TestClient, session: Session):
    lst = _create_list(client)
    milk = _tap(client, lst["id"], "Leche")
    cart = _pid(session, milk)
    assert cart is not None

    response = _delete(client, lst["id"], cart)

    assert response.status_code == 409
    assert response.json()["detail"] == "Purchase is still open"
    assert _pid(session, milk) == cart


def test_a_purchase_of_another_list_cannot_be_deleted(client: TestClient):
    mine = _create_list(client)
    other = _create_list(client)
    made = _manual(client, mine["id"], date=_today_in_madrid()).json()

    response = _delete(client, other["id"], made["id"])

    assert response.status_code == 404
    assert response.json()["detail"] == "Purchase not found"
    assert _trip_ids(client, mine["id"]) == [made["id"]]


def test_a_non_member_cannot_delete(client: TestClient, other_client: TestClient):
    lst = _create_list(client)
    made = _manual(client, lst["id"], date=_today_in_madrid()).json()

    assert _delete(other_client, lst["id"], made["id"]).status_code == 403
    assert _trip_ids(client, lst["id"]) == [made["id"]]


def test_deleting_bumps_the_lists_updated_at_and_sends_no_push(
    client: TestClient, session: Session
):
    lst = _create_list(client)
    made = _manual(client, lst["id"], date=_today_in_madrid(), total=10.0).json()
    row = session.get_one(List, lst["id"])
    session.refresh(row)
    before = row.updated_at

    with patch("app.routers.purchases.notify_list_change") as notify:
        assert _delete(client, lst["id"], made["id"]).status_code == 204

    session.refresh(row)
    assert row.updated_at > before
    notify.assert_not_called()


def test_the_scan_of_a_deleted_purchase_cannot_be_linked_again(
    client: TestClient, session: Session, user
):
    lst = _create_list(client)
    made = _manual(client, lst["id"], date=_today_in_madrid(), total=10.0).json()
    scan = ReceiptScan(
        list_id=lst["id"],
        scanned_by=user.id,
        purchase_id=made["id"],
        applied_at=datetime.now(UTC),
    )
    session.add(scan)
    session.commit()
    scan_id = scan.id
    assert _delete(client, lst["id"], made["id"]).status_code == 204

    response = _manual(client, lst["id"], date=_today_in_madrid(), scan_id=scan_id)

    assert response.status_code == 409
    assert response.json()["detail"] == "scan_already_linked"


def _with_instants(row: dict) -> dict:
    return {
        key: datetime.fromisoformat(value) if key.endswith("_at") and value else value
        for key, value in row.items()
    }


def test_the_stack_matches_the_vectors_the_app_builds_it_from(client: TestClient, session: Session):
    lst = _create_list(client)
    user_id = session.exec(select(List.owner_id).where(List.id == lst["id"])).one()
    session.add_all(
        Purchase(list_id=lst["id"], **_with_instants(row)) for row in _STACK_VECTORS["purchases"]
    )
    session.add_all(
        ListItem(list_id=lst["id"], added_by=user_id, name=row["id"], **_with_instants(row))
        for row in _STACK_VECTORS["lines"]
    )
    session.commit()

    page = client.get(f"/lists/{lst['id']}/purchases?limit=100&include_items=true").json()

    assert [
        {
            "id": trip["id"],
            "items_total": trip["items_total"],
            "items": [line["id"] for line in trip["items"]],
        }
        for trip in page["purchases"]
    ] == _STACK_VECTORS["stack"]
    assert [trip["line_count"] for trip in page["purchases"]] == [
        len(trip["items"]) for trip in page["purchases"]
    ]
