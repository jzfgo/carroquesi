from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session

from app.db.models import ListItem, Purchase


@pytest.fixture(name="list_id")
def list_id_fixture(client: TestClient) -> str:
    return client.post("/lists", json={"name": "Casa"}).json()["id"]


def _line(client: TestClient, list_id: str, *, bought: bool = True, **fields) -> tuple[str, str]:
    item = client.post(f"/lists/{list_id}/items", json={"name": "Leche", **fields}).json()
    url = f"/lists/{list_id}/items/{item['id']}"
    if bought:
        client.patch(url, json={"purchased": True})
    return url, item["id"]


def _row(session: Session, item_id: str) -> ListItem:
    row = session.get_one(ListItem, item_id)
    session.refresh(row)
    return row


def _end_trip(session: Session, item_id: str, field: str) -> None:
    trip = session.get_one(Purchase, _row(session, item_id).purchase_id)
    setattr(trip, field, datetime.now(UTC) - timedelta(hours=1))
    session.add(trip)
    session.commit()


def _lose_trip(session: Session, item_id: str) -> None:
    row = _row(session, item_id)
    row.purchase_id = None
    session.add(row)
    session.commit()


def test_a_price_and_another_field_are_saved_in_one_request(client: TestClient, list_id: str):
    url, _ = _line(client, list_id)

    saved = client.patch(url, json={"price": 1.02, "price_per": None, "brand": "Río"}).json()

    assert (saved["price"], saved["price_per"], saved["brand"]) == (1.02, None, "Río")


def test_a_price_can_be_per_kilo_with_a_quantity_that_is_no_weight(
    client: TestClient, list_id: str
):
    url, _ = _line(client, list_id, quantity="2")

    saved = client.patch(url, json={"price": 5.95, "price_per": "KILOGRAM"}).json()

    assert (saved["price"], saved["price_per"], saved["quantity"]) == (5.95, "KILOGRAM", "2")


def test_a_price_sent_without_its_unit_keeps_the_unit(client: TestClient, list_id: str):
    url, _ = _line(client, list_id, price=5.95, price_per="KILOGRAM")

    assert client.patch(url, json={"price": 6.10}).json()["price_per"] == "KILOGRAM"


def test_a_price_change_leaves_its_store(client: TestClient, list_id: str):
    url, _ = _line(client, list_id, price=1.02, price_store="Lidl")

    assert client.patch(url, json={"price": 1.05}).json()["price_store"] == "Lidl"


def test_a_corrected_price_replaces_its_history_entry(
    client: TestClient, session: Session, list_id: str
):
    url, item_id = _line(client, list_id, price=1.02)
    _end_trip(session, item_id, "closed_at")
    [before] = client.get(f"{url}/prices").json()["entries"]

    assert client.patch(url, json={"price": 1.20}).status_code == 200

    [after] = client.get(f"{url}/prices").json()["entries"]
    assert after == {**before, "amount": 1.20}


def test_a_price_change_on_a_bought_line_keeps_updated_at(
    client: TestClient, session: Session, list_id: str
):
    url, item_id = _line(client, list_id)
    row = _row(session, item_id)
    row.updated_at = datetime.now(UTC) - timedelta(days=2)
    session.add(row)
    session.commit()
    before = _row(session, item_id).updated_at

    client.patch(url, json={"price": 1.02, "price_per": None})

    assert _row(session, item_id).updated_at == before


@pytest.mark.parametrize("bought", [True, False], ids=["open-cart", "pending"])
def test_clearing_a_price_empties_every_price_field(
    client: TestClient, session: Session, list_id: str, bought: bool
):
    url, item_id = _line(
        client, list_id, bought=bought, price=5.95, price_per="KILOGRAM", price_store="Lidl"
    )
    row = _row(session, item_id)
    row.price_reduced, row.price_before = True, 7.0
    session.add(row)
    session.commit()

    assert client.patch(url, json={"price": None}).status_code == 200

    row = _row(session, item_id)
    assert (row.price, row.price_per, row.price_store) == (None, None, None)
    assert (row.price_reduced, row.price_before) == (False, None)


@pytest.mark.parametrize(
    "end",
    [
        lambda session, item_id: _end_trip(session, item_id, "closed_at"),
        lambda session, item_id: _end_trip(session, item_id, "tears_off_at"),
        _lose_trip,
    ],
    ids=["closed", "torn-off", "no-trip"],
)
def test_a_price_cannot_be_cleared_once_the_purchase_ended(
    client: TestClient, session: Session, list_id: str, end
):
    url, item_id = _line(client, list_id, price=1.02)
    end(session, item_id)

    assert client.patch(url, json={"price": None, "brand": "Río"}).status_code == 422

    row = _row(session, item_id)
    assert (row.price, row.brand) == (1.02, None)


def test_an_unpurchase_in_the_grace_window_can_clear_the_price(
    client: TestClient, session: Session, list_id: str
):
    url, item_id = _line(client, list_id, price=1.02)
    _end_trip(session, item_id, "closed_at")

    assert client.patch(url, json={"purchased": False, "price": None}).status_code == 200

    row = _row(session, item_id)
    assert (row.purchased_at, row.price) == (None, None)


def test_an_unpurchase_past_the_grace_window_does_not_clear_the_price(
    client: TestClient, session: Session, list_id: str
):
    url, item_id = _line(client, list_id, price=1.02)
    _end_trip(session, item_id, "closed_at")
    row = _row(session, item_id)
    row.updated_at = datetime.now(UTC) - timedelta(days=2)
    session.add(row)
    session.commit()

    assert client.patch(url, json={"purchased": False, "price": None}).status_code == 409

    session.rollback()
    row = _row(session, item_id)
    assert row.purchased_at is not None
    assert row.price == 1.02


@pytest.mark.parametrize(
    "patch",
    [
        {"price_per": "KILOGRAM"},
        {"price_per": None},
        {"price": None, "price_per": "KILOGRAM"},
    ],
)
def test_an_incomplete_price_is_refused(client: TestClient, list_id: str, patch: dict):
    url, _ = _line(client, list_id, price=1.02)

    assert client.patch(url, json=patch).status_code == 422


@pytest.mark.parametrize("price", [0, -0.0, -1])
def test_a_price_not_above_zero_is_refused_with_one_message(
    client: TestClient, list_id: str, price: float
):
    url, _ = _line(client, list_id, price=1.02)

    refused = client.patch(url, json={"price": price})

    assert (refused.status_code, refused.json()["detail"]) == (
        422,
        "price must be greater than 0",
    )


def _send_raw_json(client: TestClient, method: str, url: str, body: str):
    return client.request(
        method, url, content=body.encode(), headers={"content-type": "application/json"}
    )


@pytest.mark.parametrize("bad", ["NaN", "Infinity", "-Infinity"])
def test_a_price_that_is_no_finite_number_is_refused_on_a_line(
    client: TestClient, session: Session, list_id: str, bad: str
):
    url, item_id = _line(client, list_id, price=1.02)

    assert _send_raw_json(client, "PATCH", url, f'{{"price": {bad}}}').status_code == 422

    assert _row(session, item_id).price == 1.02


@pytest.mark.parametrize("bad", ["NaN", "Infinity", "-Infinity", "-1"])
def test_a_line_cannot_be_added_with_a_bad_price(client: TestClient, list_id: str, bad: str):
    url = f"/lists/{list_id}/items"

    refused = _send_raw_json(client, "POST", url, f'{{"name": "Pan", "price": {bad}}}')

    assert refused.status_code == 422
    assert client.get(url).json() == []


def test_a_line_can_be_added_with_a_price_of_zero(client: TestClient, list_id: str):
    added = client.post(f"/lists/{list_id}/items", json={"name": "Pan", "price": 0})

    assert (added.status_code, added.json()["price"]) == (201, 0)


def test_a_non_member_cannot_change_a_price(
    client: TestClient, other_client: TestClient, list_id: str
):
    url, _ = _line(client, list_id)

    assert other_client.patch(url, json={"price": 1.02}).status_code == 403


@pytest.mark.parametrize("method", ["POST", "PATCH", "DELETE"])
def test_the_price_history_is_read_only(client: TestClient, list_id: str, method: str):
    url, _ = _line(client, list_id)

    assert client.request(method, f"{url}/prices", json={"amount": 1}).status_code == 405
