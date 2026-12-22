from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event
from sqlmodel import Session, select

from app.db.models import BarcodeCache, Category, List, ListItem, ListProduct, Purchase
from app.services.product_category import fill_from_openfoodfacts

LECHE = "8410000000017"


@pytest.fixture(autouse=True)
def vocabulary(session: Session):
    session.add_all(
        [
            Category(id="en:milks", name_es="Leches", taxonomy="food"),
            Category(id="en:whole-milks", name_es="Leche entera", taxonomy="food"),
            Category(id="en:waters", name_es="Aguas", taxonomy="food"),
        ]
    )
    session.add(
        BarcodeCache(ean=LECHE, name="Leche entera", categories_tags=["en:milks", "en:whole-milks"])
    )
    session.commit()


def _list(client: TestClient) -> str:
    return client.post("/lists", json={"name": "Casa"}).json()["id"]


def _add(client: TestClient, list_id: str, name: str, **fields) -> dict:
    return client.post(f"/lists/{list_id}/items", json={"name": name, **fields}).json()


def _store(session: Session, list_id: str, name: str, category: str, source: str) -> None:
    session.add(
        ListProduct(
            list_id=list_id,
            name_folded=name,
            brand_folded="",
            category=category,
            category_source=source,
        )
    )
    session.commit()


def _rows(session: Session) -> dict[str, tuple[str, str]]:
    session.expire_all()
    return {
        row.name_folded: (row.category, row.category_source)
        for row in session.exec(select(ListProduct)).all()
    }


def _items(client: TestClient, list_id: str) -> dict[str, dict]:
    return {item["name"]: item for item in client.get(f"/lists/{list_id}/items").json()}


def test_an_item_reads_its_products_category_and_source(client: TestClient, session: Session):
    list_id = _list(client)
    _add(client, list_id, "Leche")
    _add(client, list_id, "Pan")
    _store(session, list_id, "leche", "en:milks", "ai")

    items = _items(client, list_id)

    assert items["Leche"]["category"] == {"id": "en:milks", "name": "Leches"}
    assert items["Leche"]["category_source"] == "ai"
    assert items["Pan"]["category"] is None
    assert items["Pan"]["category_source"] is None


def test_a_category_stored_as_off_reads_as_openfoodfacts(client: TestClient, session: Session):
    list_id = _list(client)
    _add(client, list_id, "Leche")
    _store(session, list_id, "leche", "en:milks", "off")

    assert _items(client, list_id)["Leche"]["category_source"] == "openfoodfacts"


def test_the_brand_is_part_of_the_product(client: TestClient, session: Session):
    list_id = _list(client)
    owner = session.get_one(List, list_id).owner_id
    for brand in ("Pascual", "Puleva"):
        session.add(ListItem(list_id=list_id, added_by=owner, name="Leche", brand=brand))
    session.add(
        ListProduct(
            list_id=list_id,
            name_folded="leche",
            brand_folded="pascual",
            category="en:milks",
            category_source="typed",
        )
    )
    session.commit()

    lines = client.get(f"/lists/{list_id}/items").json()

    by_brand = {line["brand"]: line["category"] for line in lines}
    assert by_brand == {"Pascual": {"id": "en:milks", "name": "Leches"}, "Puleva": None}


def test_a_stored_category_out_of_the_vocabulary_reads_as_none(
    client: TestClient, session: Session
):
    list_id = _list(client)
    _add(client, list_id, "Leche")
    _store(session, list_id, "leche", "en:gone", "typed")

    leche = _items(client, list_id)["Leche"]

    assert (leche["category"], leche["category_source"]) == (None, None)


def test_another_lists_category_does_not_leak(client: TestClient, session: Session, second_list):
    list_id = _list(client)
    _add(client, list_id, "Leche")
    _store(session, second_list["id"], "leche", "en:milks", "typed")

    assert _items(client, list_id)["Leche"]["category"] is None


def _statements(session: Session, run) -> int:
    count = 0

    def on_execute(*_args):
        nonlocal count
        count += 1

    engine = session.get_bind()
    event.listen(engine, "before_cursor_execute", on_execute)
    try:
        run()
    finally:
        event.remove(engine, "before_cursor_execute", on_execute)
    return count


def test_a_list_read_does_not_query_per_line(client: TestClient, session: Session):
    list_id = _list(client)
    _add(client, list_id, "Leche")
    _store(session, list_id, "leche", "en:milks", "ai")
    one = _statements(session, lambda: client.get(f"/lists/{list_id}/items"))
    for name in ("Agua", "Pan", "Huevos"):
        _add(client, list_id, name)
        _store(session, list_id, name.lower(), "en:waters", "openfoodfacts")

    assert _statements(session, lambda: client.get(f"/lists/{list_id}/items")) == one


def test_the_vocabulary_lists_ids_and_names_and_is_cached(client: TestClient):
    response = client.get("/categories")

    assert response.status_code == 200
    assert response.headers["cache-control"] == "private, max-age=86400"
    assert {"id": "en:milks", "name": "Leches"} in response.json()
    assert len(response.json()) == 3


def test_a_picked_category_is_stored_as_typed(client: TestClient, session: Session):
    list_id = _list(client)
    item = _add(client, list_id, "Leche")

    response = client.patch(f"/lists/{list_id}/items/{item['id']}", json={"category": "en:milks"})

    assert response.status_code == 200
    assert response.json()["category"] == {"id": "en:milks", "name": "Leches"}
    assert response.json()["category_source"] == "typed"
    assert _rows(session) == {"leche": ("en:milks", "typed")}


def test_a_pick_lands_on_the_lines_name_and_brand(client: TestClient, session: Session):
    list_id = _list(client)
    item = _add(client, list_id, "Leche", brand="Pascual")

    client.patch(f"/lists/{list_id}/items/{item['id']}", json={"category": "en:milks"})

    session.expire_all()
    row = session.exec(select(ListProduct)).one()
    assert (row.name_folded, row.brand_folded) == ("leche", "pascual")


@pytest.mark.parametrize("category", ["en:unknown", None])
def test_a_category_out_of_the_vocabulary_is_refused(
    client: TestClient, session: Session, category
):
    list_id = _list(client)
    item = _add(client, list_id, "Leche")

    response = client.patch(f"/lists/{list_id}/items/{item['id']}", json={"category": category})

    assert response.status_code == 422
    assert response.json()["detail"] == "unknown_category"
    assert _rows(session) == {}


def test_a_pick_beside_a_new_ean_wins_over_the_eans_category(client: TestClient, session: Session):
    list_id = _list(client)
    item = _add(client, list_id, "Leche")

    response = client.patch(
        f"/lists/{list_id}/items/{item['id']}", json={"ean": LECHE, "category": "en:waters"}
    )

    assert response.json()["category_source"] == "typed"
    assert _rows(session) == {"leche": ("en:waters", "typed")}


def test_accepting_the_guess_survives_the_nightly_fill(client: TestClient, session: Session):
    list_id = _list(client)
    item = _add(client, list_id, "Leche", ean=LECHE)
    _store_ai = session.exec(select(ListProduct)).one()
    _store_ai.category, _store_ai.category_source = "en:milks", "ai"
    session.add(_store_ai)
    session.commit()

    client.patch(f"/lists/{list_id}/items/{item['id']}", json={"category": "en:milks"})
    fill_from_openfoodfacts(session)

    assert _rows(session) == {"leche": ("en:milks", "typed")}


def test_a_rename_with_a_pick_puts_the_pick_on_the_new_product(
    client: TestClient, session: Session
):
    list_id = _list(client)
    item = _add(client, list_id, "Leche")
    _store(session, list_id, "leche", "en:milks", "ai")
    _store(session, list_id, "agua", "en:whole-milks", "typed")

    client.patch(
        f"/lists/{list_id}/items/{item['id']}", json={"name": "Agua", "category": "en:waters"}
    )

    assert _rows(session) == {
        "leche": ("en:milks", "ai"),
        "agua": ("en:waters", "typed"),
    }


def test_a_rename_without_a_pick_keeps_the_new_products_category(
    client: TestClient, session: Session
):
    list_id = _list(client)
    item = _add(client, list_id, "Leche")
    _store(session, list_id, "leche", "en:milks", "typed")
    _store(session, list_id, "agua", "en:waters", "ai")

    response = client.patch(f"/lists/{list_id}/items/{item['id']}", json={"name": "Agua"})

    assert response.json()["category"] == {"id": "en:waters", "name": "Aguas"}
    assert _rows(session)["agua"] == ("en:waters", "ai")


def _aged(session: Session, item_id: str) -> datetime:
    item = session.get(ListItem, item_id)
    assert item is not None
    item.updated_at = datetime.now(UTC) - timedelta(days=1)
    session.add(item)
    session.commit()
    session.refresh(item)
    return item.updated_at


@pytest.mark.parametrize("bought", [True, False])
def test_a_category_only_save_does_not_stamp_the_line_but_bumps_the_list(
    client: TestClient, session: Session, bought: bool
):
    list_id = _list(client)
    item = _add(client, list_id, "Leche")
    url = f"/lists/{list_id}/items/{item['id']}"
    if bought:
        client.patch(url, json={"purchased": True})
    aged = _aged(session, item["id"])
    lst = session.get(List, list_id)
    assert lst is not None
    list_before = lst.updated_at

    assert client.patch(url, json={"category": "en:milks"}).status_code == 200

    session.expire_all()
    line = session.get(ListItem, item["id"])
    lst = session.get(List, list_id)
    assert line is not None and lst is not None
    assert line.updated_at == aged
    assert lst.updated_at > list_before


def test_a_category_only_save_on_a_closed_trip_does_not_stamp_the_line(
    client: TestClient, session: Session
):
    list_id = _list(client)
    item = _add(client, list_id, "Leche")
    url = f"/lists/{list_id}/items/{item['id']}"
    client.patch(url, json={"purchased": True})
    line = session.get_one(ListItem, item["id"])
    trip = session.get_one(Purchase, line.purchase_id)
    trip.closed_at = datetime.now(UTC) - timedelta(days=2)
    session.add(trip)
    session.commit()
    aged = _aged(session, item["id"])

    response = client.patch(url, json={"category": "en:milks"})

    assert response.status_code == 200
    assert response.json()["category_source"] == "typed"
    session.expire_all()
    assert session.get_one(ListItem, item["id"]).updated_at == aged
