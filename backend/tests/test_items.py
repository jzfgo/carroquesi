from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session


def _create_list(client):
    return client.post("/lists", json={"name": "Shopping"}).json()


def test_add_item(client: TestClient):
    lst = _create_list(client)
    response = client.post(f"/lists/{lst['id']}/items", json={"name": "Milk"})
    assert response.status_code == 201
    assert response.json()["name"] == "Milk"
    assert response.json()["purchased"] is False
    assert response.json()["stores"] == []


def test_get_items(client: TestClient):
    lst = _create_list(client)
    client.post(f"/lists/{lst['id']}/items", json={"name": "Eggs"})
    client.post(f"/lists/{lst['id']}/items", json={"name": "Butter"})
    response = client.get(f"/lists/{lst['id']}/items")
    assert response.status_code == 200
    assert len(response.json()) == 2


def test_update_item_marks_purchased(client: TestClient):
    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    response = client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True})
    assert response.status_code == 200
    assert response.json()["purchased"] is True


def test_delete_item(client: TestClient, session: Session):
    from app.db.models import ListItem

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "To Delete"}).json()
    response = client.delete(f"/lists/{lst['id']}/items/{item['id']}")
    assert response.status_code == 204
    assert session.get(ListItem, item["id"]) is None


def test_non_member_cannot_add_item(other_client: TestClient, client: TestClient):
    lst = client.post("/lists", json={"name": "Private"}).json()
    response = other_client.post(f"/lists/{lst['id']}/items", json={"name": "Hack"})
    assert response.status_code == 403


def test_add_item_bumps_updated_at(client: TestClient, session: Session):
    from app.db.models import List

    lst = _create_list(client)
    old_updated_at = session.get_one(List, lst["id"]).updated_at
    client.post(f"/lists/{lst['id']}/items", json={"name": "Tomato"})
    session.expire_all()
    new_updated_at = session.get_one(List, lst["id"]).updated_at
    assert new_updated_at >= old_updated_at


def test_add_item_with_multiple_stores(client: TestClient):
    lst = _create_list(client)
    response = client.post(
        f"/lists/{lst['id']}/items",
        json={"name": "Milk", "stores": ["Mercadona", "Carrefour"]},
    )
    assert response.status_code == 201
    assert response.json()["stores"] == ["Mercadona", "Carrefour"]


def test_update_item_stores(client: TestClient):
    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Milk"}).json()
    response = client.patch(
        f"/lists/{lst['id']}/items/{item['id']}",
        json={"stores": ["Lidl"]},
    )
    assert response.status_code == 200
    assert response.json()["stores"] == ["Lidl"]


def test_update_item_clears_stores(client: TestClient):
    lst = _create_list(client)
    item = client.post(
        f"/lists/{lst['id']}/items",
        json={"name": "Milk", "stores": ["Mercadona"]},
    ).json()
    response = client.patch(
        f"/lists/{lst['id']}/items/{item['id']}",
        json={"stores": []},
    )
    assert response.status_code == 200
    assert response.json()["stores"] == []


def test_update_item_sets_purchased_at(client: TestClient, session: Session):
    from app.db.models import ListItem

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    assert item["purchased"] is False

    response = client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True})
    assert response.status_code == 200
    assert response.json()["purchased"] is True

    db_item = session.get_one(ListItem, item["id"])
    session.refresh(db_item)
    assert db_item.purchased_at is not None


def test_update_item_clears_purchased_at(client: TestClient, session: Session):
    from app.db.models import ListItem

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True})

    response = client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": False})
    assert response.status_code == 200
    assert response.json()["purchased"] is False

    db_item = session.get_one(ListItem, item["id"])
    session.refresh(db_item)
    assert db_item.purchased_at is None


def test_repurchase_does_not_overwrite_purchased_at(client: TestClient, session: Session):
    from app.db.models import ListItem

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True})

    db_item = session.get_one(ListItem, item["id"])
    session.refresh(db_item)
    original_purchased_at = db_item.purchased_at

    client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True})
    session.refresh(db_item)
    assert db_item.purchased_at == original_purchased_at


def _purchase_and_age(
    client, session, lst, item, *, tear_off=None, closed_at=None, updated_ago=None
):
    from app.db.models import ListItem, Purchase

    client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True})
    db_item = session.get_one(ListItem, item["id"])
    session.refresh(db_item)
    trip = session.get_one(Purchase, db_item.purchase_id)
    now = datetime.now(UTC)
    if tear_off is not None:
        trip.tears_off_at = tear_off
    if closed_at is not None:
        trip.closed_at = closed_at
    session.add(trip)
    if updated_ago is not None:
        db_item.updated_at = now - updated_ago
        session.add(db_item)
    session.commit()
    return trip


def test_unpurchase_allowed_while_the_trip_is_open(client: TestClient):
    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True})

    response = client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": False})
    assert response.status_code == 200
    assert response.json()["purchased"] is False


def test_cannot_unpurchase_after_the_trip_tore_off(client: TestClient, session: Session):
    from app.routers.items import UNPURCHASE_GRACE

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    now = datetime.now(UTC)
    _purchase_and_age(
        client,
        session,
        lst,
        item,
        tear_off=now - timedelta(hours=1),
        updated_ago=UNPURCHASE_GRACE + timedelta(minutes=1),
    )

    response = client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": False})
    assert response.status_code == 409


def test_unpurchase_blocked_when_the_trip_closed_before_a_future_tear_off(
    client: TestClient, session: Session
):
    from app.routers.items import UNPURCHASE_GRACE

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    now = datetime.now(UTC)
    trip = _purchase_and_age(
        client,
        session,
        lst,
        item,
        closed_at=now - timedelta(hours=1),
        updated_ago=UNPURCHASE_GRACE + timedelta(minutes=1),
    )
    assert trip.tears_off_at > now

    response = client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": False})
    assert response.status_code == 409


@pytest.mark.parametrize(
    ("bought_quantity", "extra"),
    [
        (None, {}),
        (None, {"quantity": "2"}),
        (None, {"purchased_quantity": None}),
        ("3", {"purchased_quantity": "3"}),
    ],
    ids=[
        "purchased-only",
        "with-a-correction",
        "same-purchased-quantity-unset",
        "same-purchased-quantity",
    ],
)
def test_repeat_purchase_does_not_reopen_the_write_grace(
    client: TestClient, session: Session, bought_quantity: str | None, extra: dict
):
    from app.db.models import ListItem
    from app.routers.items import UNPURCHASE_GRACE

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread", "quantity": "2"}).json()
    now = datetime.now(UTC)
    _purchase_and_age(
        client,
        session,
        lst,
        item,
        closed_at=now - timedelta(hours=1),
        updated_ago=UNPURCHASE_GRACE + timedelta(minutes=1),
    )
    db_item = session.get_one(ListItem, item["id"])
    session.refresh(db_item)
    db_item.purchased_quantity = bought_quantity
    session.add(db_item)
    session.commit()
    session.refresh(db_item)
    aged_updated_at = db_item.updated_at

    response = client.patch(
        f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True, **extra}
    )
    assert response.status_code == 200
    session.refresh(db_item)
    assert db_item.updated_at == aged_updated_at

    response = client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": False})
    assert response.status_code == 409


def test_repeat_purchase_with_a_real_change_still_stamps(client: TestClient, session: Session):
    from app.db.models import ListItem
    from app.routers.items import UNPURCHASE_GRACE

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    now = datetime.now(UTC)
    _purchase_and_age(
        client,
        session,
        lst,
        item,
        closed_at=now - timedelta(hours=1),
        updated_ago=UNPURCHASE_GRACE + timedelta(minutes=1),
    )
    db_item = session.get_one(ListItem, item["id"])
    session.refresh(db_item)
    aged_updated_at = db_item.updated_at

    response = client.patch(
        f"/lists/{lst['id']}/items/{item['id']}",
        json={"purchased": True, "purchased_quantity": "3"},
    )
    assert response.status_code == 200
    assert response.json()["purchased_quantity"] == "3"
    session.refresh(db_item)
    assert db_item.updated_at > aged_updated_at

    response = client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": False})
    assert response.status_code == 200


def test_unpurchase_backdated_item_within_write_grace(client: TestClient, session: Session):
    from app.db.models import ListItem

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    now = datetime.now(UTC)
    _purchase_and_age(client, session, lst, item, tear_off=now - timedelta(days=2))

    db_item = session.get_one(ListItem, item["id"])
    db_item.purchased_at = now - timedelta(days=2)
    session.add(db_item)
    session.commit()

    response = client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": False})
    assert response.status_code == 200
    assert response.json()["purchased"] is False

    session.refresh(db_item)
    assert db_item.purchased_at is None


def test_cannot_unpurchase_when_write_grace_expired(client: TestClient, session: Session):
    from app.routers.items import UNPURCHASE_GRACE

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    now = datetime.now(UTC)
    _purchase_and_age(
        client,
        session,
        lst,
        item,
        tear_off=now - timedelta(days=2),
        updated_ago=UNPURCHASE_GRACE + timedelta(minutes=1),
    )

    response = client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": False})
    assert response.status_code == 409


def test_unpurchase_treats_a_dangling_trip_as_closed_but_grace_rescues(
    client: TestClient, session: Session
):
    from app.db.models import ListItem
    from app.routers.items import UNPURCHASE_GRACE

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True})

    now = datetime.now(UTC)
    db_item = session.get_one(ListItem, item["id"])
    session.refresh(db_item)
    db_item.purchase_id = "no-such-trip"
    db_item.updated_at = now - UNPURCHASE_GRACE - timedelta(minutes=1)
    session.add(db_item)
    session.commit()

    response = client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": False})
    assert response.status_code == 409

    db_item.updated_at = now
    session.add(db_item)
    session.commit()

    response = client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": False})
    assert response.status_code == 200
    session.refresh(db_item)
    assert db_item.purchased_at is None


def test_purchase_assigns_the_open_trip(client: TestClient, session: Session):
    from sqlmodel import select

    from app.db.models import ListItem, Purchase

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    response = client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True})
    assert response.status_code == 200

    db_item = session.get_one(ListItem, item["id"])
    session.refresh(db_item)
    assert db_item.purchase_id is not None
    trip = session.get_one(Purchase, db_item.purchase_id)
    assert trip.list_id == lst["id"]
    assert trip.opened_at == db_item.purchased_at
    assert trip.closed_at is None
    assert db_item.purchased_at is not None
    assert trip.tears_off_at > db_item.purchased_at
    assert len(session.exec(select(Purchase)).all()) == 1


def test_two_purchases_share_one_trip(client: TestClient, session: Session):
    from sqlmodel import select

    from app.db.models import ListItem, Purchase

    lst = _create_list(client)
    first = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    second = client.post(f"/lists/{lst['id']}/items", json={"name": "Milk"}).json()
    client.patch(f"/lists/{lst['id']}/items/{first['id']}", json={"purchased": True})
    client.patch(f"/lists/{lst['id']}/items/{second['id']}", json={"purchased": True})

    session.expire_all()
    ids = {
        session.get_one(ListItem, first["id"]).purchase_id,
        session.get_one(ListItem, second["id"]).purchase_id,
    }
    assert None not in ids
    assert len(ids) == 1
    assert len(session.exec(select(Purchase)).all()) == 1


def test_purchase_without_timezone_header_stamps_a_utc_boundary(
    client: TestClient, session: Session
):
    from app.db.models import ListItem, Purchase
    from app.services.trips import tears_off_at_for

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True})

    db_item = session.get_one(ListItem, item["id"])
    session.refresh(db_item)
    trip = session.get_one(Purchase, db_item.purchase_id)
    assert db_item.purchased_at is not None
    assert trip.tears_off_at == tears_off_at_for(db_item.purchased_at, UTC)


def test_purchase_stamps_the_boundary_in_the_clients_zone(client: TestClient, session: Session):
    from zoneinfo import ZoneInfo

    from app.db.models import ListItem, Purchase
    from app.services.trips import tears_off_at_for

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    client.patch(
        f"/lists/{lst['id']}/items/{item['id']}",
        json={"purchased": True},
        headers={"X-Client-Timezone": "Etc/GMT+12"},
    )

    db_item = session.get_one(ListItem, item["id"])
    session.refresh(db_item)
    trip = session.get_one(Purchase, db_item.purchase_id)
    assert db_item.purchased_at is not None
    assert trip.tears_off_at == tears_off_at_for(db_item.purchased_at, ZoneInfo("Etc/GMT+12"))


def test_unpurchase_clears_the_trip_link_and_deletes_the_emptied_open_trip(
    client: TestClient, session: Session
):
    from sqlmodel import select

    from app.db.models import ListItem, Purchase

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True})

    response = client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": False})
    assert response.status_code == 200

    db_item = session.get_one(ListItem, item["id"])
    session.refresh(db_item)
    assert db_item.purchase_id is None
    assert session.exec(select(Purchase)).all() == []


def test_unpurchase_keeps_an_open_trip_that_still_has_items(client: TestClient, session: Session):
    from app.db.models import ListItem, Purchase

    lst = _create_list(client)
    first = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    second = client.post(f"/lists/{lst['id']}/items", json={"name": "Milk"}).json()
    client.patch(f"/lists/{lst['id']}/items/{first['id']}", json={"purchased": True})
    client.patch(f"/lists/{lst['id']}/items/{second['id']}", json={"purchased": True})

    trip_id = session.get_one(ListItem, first["id"]).purchase_id
    client.patch(f"/lists/{lst['id']}/items/{first['id']}", json={"purchased": False})

    session.expire_all()
    assert session.get(Purchase, trip_id) is not None
    assert session.get_one(ListItem, second["id"]).purchase_id == trip_id
    assert session.get_one(ListItem, first["id"]).purchase_id is None


def test_unpurchase_never_deletes_a_closed_trip(client: TestClient, session: Session):
    from app.db.models import ListItem, Purchase

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True})

    db_item = session.get_one(ListItem, item["id"])
    session.refresh(db_item)
    trip = session.get_one(Purchase, db_item.purchase_id)
    trip.closed_at = datetime.now(UTC)
    session.add(trip)
    session.commit()

    response = client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": False})
    assert response.status_code == 200

    session.expire_all()
    assert session.get(Purchase, trip.id) is not None
    session.refresh(db_item)
    assert db_item.purchase_id is None


def test_add_item_with_ean(client: TestClient):
    lst = _create_list(client)
    response = client.post(
        f"/lists/{lst['id']}/items",
        json={"name": "Leche", "ean": "8410188082498"},
    )
    assert response.status_code == 201
    assert response.json()["ean"] == "8410188082498"


def test_add_item_without_ean(client: TestClient):
    lst = _create_list(client)
    response = client.post(f"/lists/{lst['id']}/items", json={"name": "Pan"})
    assert response.status_code == 201
    assert response.json()["ean"] is None


def test_get_items_has_price_fields(client: TestClient):
    lst = _create_list(client)
    client.post(f"/lists/{lst['id']}/items", json={"name": "Milk"})
    response = client.get(f"/lists/{lst['id']}/items")
    assert response.status_code == 200
    item = response.json()[0]
    assert "price" in item
    assert item["price"] is None
    assert "price_per" in item
    assert item["price_per"] is None
    assert "price_store" in item
    assert item["price_store"] is None


def test_add_item_with_inline_price(client: TestClient):
    lst = _create_list(client)
    response = client.post(
        f"/lists/{lst['id']}/items",
        json={
            "name": "Leche",
            "price": 1.5,
            "price_per": None,
            "price_store": "Mercadona",
        },
    )
    assert response.status_code == 201
    body = response.json()
    assert body["price"] == 1.5
    assert body["price_per"] is None
    assert body["price_store"] == "Mercadona"


def test_add_item_with_inline_price_per_kg(client: TestClient):
    lst = _create_list(client)
    response = client.post(
        f"/lists/{lst['id']}/items",
        json={
            "name": "Arroz",
            "price": 3.2,
            "price_per": "KILOGRAM",
            "price_store": None,
        },
    )
    assert response.status_code == 201
    body = response.json()
    assert body["price"] == 3.2
    assert body["price_per"] == "KILOGRAM"
    assert body["price_store"] is None


def test_add_item_price_per_without_price_is_rejected(client: TestClient):
    lst = _create_list(client)
    response = client.post(
        f"/lists/{lst['id']}/items",
        json={"name": "Arroz", "price_per": "KILOGRAM"},
    )
    assert response.status_code == 422


def test_add_duplicate_name_rejected(client: TestClient):
    lst = _create_list(client)
    client.post(f"/lists/{lst['id']}/items", json={"name": "Leche"})
    response = client.post(f"/lists/{lst['id']}/items", json={"name": "leche"})
    assert response.status_code == 409
    assert response.json()["detail"] == "Item already in list"


def test_add_duplicate_name_ignores_accents(client: TestClient):
    lst = _create_list(client)
    client.post(f"/lists/{lst['id']}/items", json={"name": "pimenton"})
    response = client.post(f"/lists/{lst['id']}/items", json={"name": "Pimentón"})
    assert response.status_code == 409


def test_add_duplicate_ean_rejected(client: TestClient):
    lst = _create_list(client)
    client.post(f"/lists/{lst['id']}/items", json={"name": "Yogur", "ean": "1234567890123"})
    response = client.post(
        f"/lists/{lst['id']}/items", json={"name": "Otro yogur", "ean": "1234567890123"}
    )
    assert response.status_code == 409


def test_add_same_name_as_a_pending_item_on_another_list_allowed(client: TestClient):
    first = _create_list(client)
    second = client.post("/lists", json={"name": "Otra"}).json()
    client.post(f"/lists/{first['id']}/items", json={"name": "Leche", "ean": "1234567890123"})
    response = client.post(
        f"/lists/{second['id']}/items", json={"name": "Leche", "ean": "1234567890123"}
    )
    assert response.status_code == 201


def test_add_same_name_as_purchased_item_allowed(client: TestClient):
    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Pan"}).json()
    client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True})
    response = client.post(f"/lists/{lst['id']}/items", json={"name": "Pan"})
    assert response.status_code == 201


def test_add_unique_item_allowed(client: TestClient):
    lst = _create_list(client)
    client.post(f"/lists/{lst['id']}/items", json={"name": "Tomate"})
    response = client.post(f"/lists/{lst['id']}/items", json={"name": "Lechuga"})
    assert response.status_code == 201


def test_item_read_carries_the_trips_end_instant(client: TestClient, session: Session):
    from app.db.models import ListItem, Purchase

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    assert item["purchase_ends_at"] is None

    patched = client.patch(
        f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True}
    ).json()
    db_item = session.get_one(ListItem, item["id"])
    session.refresh(db_item)
    trip = session.get_one(Purchase, db_item.purchase_id)
    assert datetime.fromisoformat(patched["purchase_ends_at"]) == trip.tears_off_at

    listed = client.get(f"/lists/{lst['id']}/items").json()
    assert datetime.fromisoformat(listed[0]["purchase_ends_at"]) == trip.tears_off_at

    closed = datetime.now(UTC) - timedelta(minutes=5)
    trip.closed_at = closed
    session.add(trip)
    session.commit()

    listed = client.get(f"/lists/{lst['id']}/items").json()
    assert datetime.fromisoformat(listed[0]["purchase_ends_at"]) == closed


def test_bought_item_without_trip_reads_as_closed(client: TestClient, session: Session):
    from app.db.models import ListItem
    from app.routers.items import UNPURCHASE_GRACE

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    db_item = session.get_one(ListItem, item["id"])
    past_grace = datetime.now(UTC) - UNPURCHASE_GRACE - timedelta(seconds=10)
    db_item.purchased_at = past_grace
    db_item.updated_at = past_grace
    db_item.purchase_id = None
    session.add(db_item)
    session.commit()

    listed = client.get(f"/lists/{lst['id']}/items").json()
    assert datetime.fromisoformat(listed[0]["purchase_ends_at"]) == datetime(1970, 1, 1, tzinfo=UTC)
    assert listed[0]["purchase_has_receipt"] is False
    assert listed[0]["purchase_store"] is None

    patched = client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"brand": "Hacendado"})
    assert patched.status_code == 200
    assert datetime.fromisoformat(patched.json()["purchase_ends_at"]) == datetime(
        1970, 1, 1, tzinfo=UTC
    )

    unpurchase = client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": False})
    assert unpurchase.status_code == 409

    summary = next(row for row in client.get("/lists").json() if row["id"] == lst["id"])
    assert summary["item_count"] == 0
    assert summary["purchased_count"] == 0
    assert summary["cart_count"] == 0


def test_bought_item_with_dangling_trip_reads_as_closed(client: TestClient, session: Session):
    from app.db.models import ListItem

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Milk"}).json()
    db_item = session.get_one(ListItem, item["id"])
    db_item.purchased_at = datetime.now(UTC)
    db_item.purchase_id = "missing-trip-id"
    session.add(db_item)
    session.commit()

    listed = client.get(f"/lists/{lst['id']}/items").json()
    assert datetime.fromisoformat(listed[0]["purchase_ends_at"]) == datetime(1970, 1, 1, tzinfo=UTC)


def test_item_read_says_whether_a_scan_claimed_the_trip(client: TestClient, session: Session):
    from app.db.models import ListItem, ReceiptScan

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    assert item["purchase_has_receipt"] is False

    patched = client.patch(
        f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True}
    ).json()
    assert patched["purchase_has_receipt"] is False

    db_item = session.get_one(ListItem, item["id"])
    session.refresh(db_item)
    session.add(
        ReceiptScan(list_id=lst["id"], scanned_by=db_item.added_by, purchase_id=db_item.purchase_id)
    )
    session.commit()

    listed = client.get(f"/lists/{lst['id']}/items").json()
    assert listed[0]["purchase_has_receipt"] is True


def test_item_read_carries_the_trip_it_was_bought_on(client: TestClient, session: Session):
    from app.db.models import ListItem

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    assert item["purchase_id"] is None

    patched = client.patch(
        f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True}
    ).json()
    db_item = session.get_one(ListItem, item["id"])
    session.refresh(db_item)
    assert db_item.purchase_id is not None
    assert patched["purchase_id"] == db_item.purchase_id

    listed = client.get(f"/lists/{lst['id']}/items").json()
    assert listed[0]["purchase_id"] == db_item.purchase_id


def test_item_read_carries_its_trip_store(client: TestClient, session: Session):
    from app.db.models import ListItem, Purchase

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    assert item["purchase_store"] is None

    client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True})
    db_item = session.get_one(ListItem, item["id"])
    session.refresh(db_item)
    trip = session.get_one(Purchase, db_item.purchase_id)
    trip.store = "Mercadona"
    session.add(trip)
    session.commit()

    listed = client.get(f"/lists/{lst['id']}/items").json()
    assert listed[0]["purchase_store"] == "Mercadona"


def test_deleting_the_last_item_in_the_cart_deletes_the_open_trip(
    client: TestClient, session: Session
):
    from app.db.models import ListItem, Purchase

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True})
    trip_id = session.get_one(ListItem, item["id"]).purchase_id

    response = client.delete(f"/lists/{lst['id']}/items/{item['id']}")
    assert response.status_code == 204

    session.expire_all()
    assert session.get(Purchase, trip_id) is None


def test_deleting_an_item_keeps_an_open_trip_that_still_has_items(
    client: TestClient, session: Session
):
    from app.db.models import ListItem, Purchase

    lst = _create_list(client)
    first = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    second = client.post(f"/lists/{lst['id']}/items", json={"name": "Milk"}).json()
    client.patch(f"/lists/{lst['id']}/items/{first['id']}", json={"purchased": True})
    client.patch(f"/lists/{lst['id']}/items/{second['id']}", json={"purchased": True})
    trip_id = session.get_one(ListItem, first["id"]).purchase_id

    client.delete(f"/lists/{lst['id']}/items/{first['id']}")

    session.expire_all()
    assert session.get(Purchase, trip_id) is not None


def test_deleting_the_last_item_never_deletes_a_closed_trip(client: TestClient, session: Session):
    from app.db.models import ListItem, Purchase

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True})
    trip = session.get_one(Purchase, session.get_one(ListItem, item["id"]).purchase_id)
    trip.closed_at = datetime.now(UTC)
    session.add(trip)
    session.commit()
    trip_id = trip.id

    client.delete(f"/lists/{lst['id']}/items/{item['id']}")

    session.expire_all()
    assert session.get(Purchase, trip_id) is not None


def test_deleting_the_last_item_keeps_a_trip_a_receipt_scan_points_at(
    client: TestClient, session: Session, user
):
    from app.db.models import ListItem, Purchase, ReceiptScan

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"}).json()
    client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True})
    trip_id = session.get_one(ListItem, item["id"]).purchase_id
    session.add(ReceiptScan(list_id=lst["id"], scanned_by=user.id, purchase_id=trip_id))
    session.commit()

    client.delete(f"/lists/{lst['id']}/items/{item['id']}")

    session.expire_all()
    assert session.get(Purchase, trip_id) is not None


def _bought(client, list_id, name, *, price_per=None, brand=None, ean=None):
    body = {"name": name, "price": 4.5, "price_per": price_per, "brand": brand, "ean": ean}
    item = client.post(f"/lists/{list_id}/items", json=body).json()
    client.patch(f"/lists/{list_id}/items/{item['id']}", json={"purchased": True})
    return item


def _feed_by_id(client, list_id):
    return {i["id"]: i for i in client.get(f"/lists/{list_id}/items").json()}


def test_feed_marks_a_product_bought_by_weight_before(client: TestClient):
    lst = _create_list(client)
    old = _bought(client, lst["id"], "Sandía", price_per="KILOGRAM")
    new = client.post(f"/lists/{lst['id']}/items", json={"name": "Sandía"}).json()
    feed = _feed_by_id(client, lst["id"])
    assert feed[old["id"]]["bought_by_weight"] is True
    assert feed[new["id"]]["bought_by_weight"] is True


def test_feed_does_not_mark_a_unit_product(client: TestClient):
    lst = _create_list(client)
    _bought(client, lst["id"], "Yogur")
    new = client.post(f"/lists/{lst['id']}/items", json={"name": "Yogur"}).json()
    assert _feed_by_id(client, lst["id"])[new["id"]]["bought_by_weight"] is False


def test_bought_by_weight_matches_brand_too(client: TestClient):
    lst = _create_list(client)
    _bought(client, lst["id"], "Pollo", price_per="KILOGRAM", brand="Marca A")
    new = client.post(f"/lists/{lst['id']}/items", json={"name": "Pollo", "brand": "Marca B"})
    assert _feed_by_id(client, lst["id"])[new.json()["id"]]["bought_by_weight"] is False


def test_bought_by_weight_marks_the_same_brand(client: TestClient):
    lst = _create_list(client)
    _bought(client, lst["id"], "Pollo", price_per="KILOGRAM", brand="Marca A")
    new = client.post(f"/lists/{lst['id']}/items", json={"name": "Pollo", "brand": "Marca A"})
    assert new.json()["bought_by_weight"] is True


def test_bought_by_weight_follows_the_ean(client: TestClient):
    lst = _create_list(client)
    _bought(client, lst["id"], "Queso tierno", price_per="KILOGRAM", ean="8410000000017")
    new = client.post(
        f"/lists/{lst['id']}/items", json={"name": "Queso", "ean": "8410000000017"}
    ).json()
    assert _feed_by_id(client, lst["id"])[new["id"]]["bought_by_weight"] is True


def test_bought_by_weight_stays_in_its_list(client: TestClient, second_list):
    lst = _create_list(client)
    _bought(client, second_list["id"], "Sandía", price_per="KILOGRAM")
    new = client.post(f"/lists/{lst['id']}/items", json={"name": "Sandía"}).json()
    assert _feed_by_id(client, lst["id"])[new["id"]]["bought_by_weight"] is False


def test_get_items_puts_pending_first_then_the_latest_purchase(
    client: TestClient, session: Session
):
    from app.db.models import ListItem

    lst = _create_list(client)
    ids = {
        name: client.post(f"/lists/{lst['id']}/items", json={"name": name}).json()["id"]
        for name in ("Huevos", "Leche", "Pan", "Sal")
    }
    now = datetime.now(UTC)
    stamps = {
        "Huevos": (now - timedelta(hours=1), None),
        "Leche": (now - timedelta(hours=2), None),
        "Pan": (now - timedelta(hours=4), now - timedelta(hours=3)),
        "Sal": (now - timedelta(hours=3), now - timedelta(minutes=30)),
    }
    for name, (created_at, purchased_at) in stamps.items():
        item = session.get_one(ListItem, ids[name])
        item.created_at = created_at
        item.purchased_at = purchased_at
        session.add(item)
    session.commit()

    names = [i["name"] for i in client.get(f"/lists/{lst['id']}/items").json()]
    assert names == ["Leche", "Huevos", "Sal", "Pan"]


def test_a_scanned_code_copies_a_bare_count_format(client: TestClient):
    lst = _create_list(client)
    first = client.post(
        f"/lists/{lst['id']}/items",
        json={"name": "Yogur", "ean": "8400000000001", "pack": {"count": 2}},
    ).json()
    client.patch(f"/lists/{lst['id']}/items/{first['id']}", json={"purchased": True})

    second = client.post(
        f"/lists/{lst['id']}/items", json={"name": "Yogur", "ean": "8400000000001"}
    ).json()
    assert second["pack"] == {"count": 2, "content": None, "unit": None, "container": None}


def test_patching_an_item_of_another_list_is_not_found(client: TestClient, second_list):
    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Pan"}).json()

    elsewhere = client.patch(
        f"/lists/{second_list['id']}/items/{item['id']}", json={"name": "Hack"}
    )
    missing = client.patch(f"/lists/{lst['id']}/items/no-such-item", json={"name": "Hack"})
    assert (elsewhere.status_code, missing.status_code) == (404, 404)


def test_deleting_an_item_of_another_list_is_not_found(
    client: TestClient, session: Session, second_list
):
    from app.db.models import ListItem

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Pan"}).json()

    elsewhere = client.delete(f"/lists/{second_list['id']}/items/{item['id']}")
    missing = client.delete(f"/lists/{lst['id']}/items/no-such-item")
    assert (elsewhere.status_code, missing.status_code) == (404, 404)
    assert session.get(ListItem, item["id"]) is not None


def _aged(session: Session, item_id: str, ago: timedelta):
    from app.db.models import ListItem

    db_item = session.get_one(ListItem, item_id)
    db_item.updated_at = datetime.now(UTC) - ago
    session.add(db_item)
    session.commit()
    return db_item.updated_at


def _updated_at(session: Session, item_id: str):
    from app.db.models import ListItem

    session.expire_all()
    return session.get_one(ListItem, item_id).updated_at


def test_purchasing_stamps_the_write(client: TestClient, session: Session):
    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Pan"}).json()
    aged = _aged(session, item["id"], timedelta(days=1))

    client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True})
    assert _updated_at(session, item["id"]) > aged


def test_renaming_stamps_the_write(client: TestClient, session: Session):
    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Pan"}).json()
    aged = _aged(session, item["id"], timedelta(days=1))

    client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"name": "Pan integral"})
    assert _updated_at(session, item["id"]) > aged


def test_a_format_and_code_correction_does_not_stamp_the_write(
    client: TestClient, session: Session
):
    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Agua"}).json()
    client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True})
    aged = _aged(session, item["id"], timedelta(days=1))

    response = client.patch(
        f"/lists/{lst['id']}/items/{item['id']}",
        json={
            "pack": {"count": 6, "content": 1.5, "unit": "l", "container": None},
            "ean": "8400000000002",
        },
    )
    assert response.status_code == 200
    assert response.json()["ean"] == "8400000000002"
    assert _updated_at(session, item["id"]) == aged


def test_a_cleared_format_is_not_read_back_from_the_name(client: TestClient):
    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Agua"}).json()
    url = f"/lists/{lst['id']}/items/{item['id']}"

    renamed = client.patch(url, json={"name": "Agua 6x1,5L", "pack": None}).json()
    assert (renamed["name"], renamed["pack"]) == ("Agua 6x1,5L", None)

    edited = client.patch(url, json={"quantity": "2"}).json()
    assert (edited["name"], edited["pack"]) == ("Agua 6x1,5L", None)


def test_unpurchase_allowed_on_an_open_trip_after_the_grace(client: TestClient, session: Session):
    from app.routers.items import UNPURCHASE_GRACE

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Pan"}).json()
    _purchase_and_age(
        client, session, lst, item, updated_ago=UNPURCHASE_GRACE + timedelta(minutes=1)
    )

    response = client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": False})
    assert response.status_code == 200


def test_unpurchase_grace_includes_its_last_instant(
    client: TestClient, session: Session, monkeypatch
):
    from app.db.models import ListItem
    from app.routers.items import UNPURCHASE_GRACE

    instant = datetime(2026, 3, 10, 12, 0, tzinfo=UTC)

    class _FrozenDatetime(datetime):
        @classmethod
        def now(cls, tz=None):
            return instant.astimezone(tz)

    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Pan"}).json()
    _purchase_and_age(client, session, lst, item, closed_at=instant - timedelta(hours=1))
    db_item = session.get_one(ListItem, item["id"])
    db_item.updated_at = instant - UNPURCHASE_GRACE
    session.add(db_item)
    session.commit()
    monkeypatch.setattr("app.routers.items.datetime", _FrozenDatetime)

    response = client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": False})
    assert response.status_code == 200


def test_a_correction_to_a_purchased_line_does_not_stamp_the_write(
    client: TestClient, session: Session
):
    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Leche"}).json()
    url = f"/lists/{lst['id']}/items/{item['id']}"
    client.patch(url, json={"purchased": True})
    aged = _aged(session, item["id"], timedelta(days=1))

    response = client.patch(
        url,
        json={
            "name": "Leche entera",
            "brand": "Pascual",
            "quantity": "2",
            "stores": ["Dia"],
            "pack": {"count": 6, "content": 1, "unit": "l", "container": None},
            "ean": "8400000000002",
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert (body["name"], body["brand"], body["quantity"], body["stores"]) == (
        "Leche entera",
        "Pascual",
        "2",
        ["Dia"],
    )
    assert _updated_at(session, item["id"]) == aged


def test_a_purchase_with_a_correction_still_stamps_the_write(client: TestClient, session: Session):
    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Leche"}).json()
    aged = _aged(session, item["id"], timedelta(days=1))

    client.patch(
        f"/lists/{lst['id']}/items/{item['id']}",
        json={"purchased": True, "name": "Leche entera"},
    )
    assert _updated_at(session, item["id"]) > aged


def test_renaming_a_purchased_line_keeps_a_typed_format(client: TestClient):
    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Agua"}).json()
    url = f"/lists/{lst['id']}/items/{item['id']}"
    client.patch(url, json={"pack": {"count": 6, "content": 1.5, "unit": "l", "container": None}})
    client.patch(url, json={"purchased": True})

    renamed = client.patch(url, json={"name": "Agua 8x1L"}).json()
    assert renamed["name"] == "Agua 8x1L"
    assert renamed["pack"]["count"] == 6


def test_a_name_over_the_limit_is_refused_on_create_and_on_rename(client: TestClient):
    lst = _create_list(client)
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "a" * 200})
    assert item.status_code == 201

    too_long = "b" * 201
    created = client.post(f"/lists/{lst['id']}/items", json={"name": too_long})
    renamed = client.patch(f"/lists/{lst['id']}/items/{item.json()['id']}", json={"name": too_long})

    assert (created.status_code, renamed.status_code) == (422, 422)


def test_bought_by_weight_ignores_case_and_accents(client: TestClient):
    lst = _create_list(client)
    _bought(client, lst["id"], "Sandía", price_per="KILOGRAM", brand="Huerta")
    new = client.post(f"/lists/{lst['id']}/items", json={"name": "sandia", "brand": "HUERTA"})
    assert new.json()["bought_by_weight"] is True
