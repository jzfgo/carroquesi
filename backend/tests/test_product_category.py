from datetime import UTC, datetime, timedelta

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.core.config import get_settings
from app.db.models import BarcodeCache, Category, List, ListItem, ListProduct, Purchase
from app.db.session import get_session
from app.routers import internal
from app.services import product_category
from app.services.classifier import get_classifier
from app.services.product_category import (
    category_from_tags,
    fill_from_openfoodfacts,
    place_from_ean,
)

LECHE = "8410000000017"
LECHE_OTRA = "8410000000024"
NADA = "8410000000031"


@pytest.fixture(autouse=True)
def vocabulary(session: Session):
    session.add_all(
        [
            Category(id="en:milks", name_es="Leches", taxonomy="food"),
            Category(id="en:whole-milks", name_es="Leche entera", taxonomy="food"),
            Category(id="en:skimmed-milks", name_es="Leche desnatada", taxonomy="food"),
        ]
    )
    session.add_all(
        [
            BarcodeCache(
                ean=LECHE,
                name="Leche entera",
                categories_tags=["en:dairies", "en:milks", "en:whole-milks", "en:uht-milks"],
            ),
            BarcodeCache(ean=LECHE_OTRA, name="Leche", categories_tags=["en:skimmed-milks"]),
            BarcodeCache(ean=NADA, name="Cosa", categories_tags=["en:groceries"]),
        ]
    )
    session.commit()


def _list(client: TestClient) -> str:
    return client.post("/lists", json={"name": "Casa"}).json()["id"]


def _add(client: TestClient, list_id: str, name: str, **fields) -> dict:
    return client.post(f"/lists/{list_id}/items", json={"name": name, **fields}).json()


def _bought(client: TestClient, list_id: str, name: str, **fields) -> dict:
    item = _add(client, list_id, name, **fields)
    return client.patch(f"/lists/{list_id}/items/{item['id']}", json={"purchased": True}).json()


def _rows(session: Session) -> dict[tuple[str, str], tuple[str, str]]:
    session.expire_all()
    return {
        (row.name_folded, row.brand_folded): (row.category, row.category_source)
        for row in session.exec(select(ListProduct)).all()
    }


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


def test_the_last_tag_in_the_vocabulary_wins():
    known = {"en:milks", "en:whole-milks"}
    tags = ["en:dairies", "en:milks", "en:whole-milks", "en:uht-milks"]
    assert category_from_tags(tags, known) == "en:whole-milks"


def test_no_tag_in_the_vocabulary_gives_no_category():
    assert category_from_tags(["en:groceries"], {"en:milks"}) is None
    assert category_from_tags(None, {"en:milks"}) is None


def test_a_line_added_with_an_ean_places_its_product(client: TestClient, session: Session):
    list_id = _list(client)

    _add(client, list_id, "Leche Entera", brand="Pascual", ean=LECHE)

    assert _rows(session) == {("leche entera", "pascual"): ("en:whole-milks", "openfoodfacts")}


def test_an_ean_with_no_known_tag_writes_nothing(client: TestClient, session: Session):
    list_id = _list(client)

    _add(client, list_id, "Cosa", ean=NADA)

    assert _rows(session) == {}


def test_an_ean_set_from_the_ficha_replaces_an_ai_guess(client: TestClient, session: Session):
    list_id = _list(client)
    item = _add(client, list_id, "Leche")
    _store(session, list_id, "leche", "en:milks", "ai")

    client.patch(f"/lists/{list_id}/items/{item['id']}", json={"ean": LECHE})

    assert _rows(session) == {("leche", ""): ("en:whole-milks", "openfoodfacts")}


def test_an_ean_never_replaces_a_typed_category(client: TestClient, session: Session):
    list_id = _list(client)
    _store(session, list_id, "leche", "en:skimmed-milks", "typed")

    _add(client, list_id, "Leche", ean=LECHE)

    assert _rows(session) == {("leche", ""): ("en:skimmed-milks", "typed")}


def test_a_typed_category_out_of_the_vocabulary_counts_as_none(
    client: TestClient, session: Session
):
    list_id = _list(client)
    _store(session, list_id, "leche", "en:gone", "typed")

    _add(client, list_id, "Leche", ean=LECHE)

    assert _rows(session) == {("leche", ""): ("en:whole-milks", "openfoodfacts")}


def test_the_most_recent_line_with_a_category_wins(client: TestClient, session: Session):
    list_id = _list(client)
    first = _add(client, list_id, "Leche", ean=LECHE)
    client.patch(f"/lists/{list_id}/items/{first['id']}", json={"purchased": True})

    _add(client, list_id, "Leche", ean=LECHE_OTRA)

    assert _rows(session) == {("leche", ""): ("en:skimmed-milks", "openfoodfacts")}


def test_a_rename_copies_the_category_and_its_source(client: TestClient, session: Session):
    list_id = _list(client)
    item = _add(client, list_id, "Lehce")
    _store(session, list_id, "lehce", "en:milks", "ai")

    client.patch(f"/lists/{list_id}/items/{item['id']}", json={"name": "Leche"})

    assert _rows(session) == {
        ("lehce", ""): ("en:milks", "ai"),
        ("leche", ""): ("en:milks", "ai"),
    }


def test_a_rename_keeps_the_new_products_own_category(client: TestClient, session: Session):
    list_id = _list(client)
    item = _add(client, list_id, "Lehce")
    _store(session, list_id, "lehce", "en:milks", "ai")
    _store(session, list_id, "leche", "en:whole-milks", "typed")

    client.patch(f"/lists/{list_id}/items/{item['id']}", json={"name": "Leche"})

    assert _rows(session)[("leche", "")] == ("en:whole-milks", "typed")


def test_a_brand_change_is_a_rename(client: TestClient, session: Session):
    list_id = _list(client)
    item = _add(client, list_id, "Leche")
    _store(session, list_id, "leche", "en:milks", "openfoodfacts")

    client.patch(f"/lists/{list_id}/items/{item['id']}", json={"brand": "Pascual"})

    assert _rows(session)[("leche", "pascual")] == ("en:milks", "openfoodfacts")


def test_a_close_line_rename_copies_the_category(client: TestClient, session: Session):
    list_id = _list(client)
    item = _add(client, list_id, "Lehce")
    client.patch(f"/lists/{list_id}/items/{item['id']}", json={"purchased": True})
    _store(session, list_id, "lehce", "en:milks", "ai")

    response = client.post(
        f"/lists/{list_id}/purchases/close",
        json={"store": "Lidl", "lines": [{"item_id": item["id"], "name": "Leche"}]},
    )

    assert response.status_code == 200
    assert _rows(session)[("leche", "")] == ("en:milks", "ai")


def test_a_close_new_item_with_an_ean_places_its_product(client: TestClient, session: Session):
    list_id = _list(client)
    item = _add(client, list_id, "Pan")
    client.patch(f"/lists/{list_id}/items/{item['id']}", json={"purchased": True})

    response = client.post(
        f"/lists/{list_id}/purchases/close",
        json={
            "store": "Lidl",
            "lines": [{"item_id": item["id"]}],
            "new_items": [{"name": "Leche", "ean": LECHE, "price": 1.0}],
        },
    )

    assert response.status_code == 200
    assert _rows(session) == {("leche", ""): ("en:whole-milks", "openfoodfacts")}


@pytest.mark.usefixtures("foreign_keys_enforced")
def test_deleting_a_list_deletes_its_products(client: TestClient, session: Session):
    list_id = _list(client)
    _add(client, list_id, "Leche", ean=LECHE)

    assert client.delete(f"/lists/{list_id}").status_code == 204

    assert _rows(session) == {}


def _line(session: Session, list_id: str, name: str, ean: str | None, **fields) -> None:
    owner = session.get_one(List, list_id).owner_id
    session.add(ListItem(list_id=list_id, added_by=owner, name=name, ean=ean, **fields))
    session.commit()


def test_a_line_that_inherits_an_ean_places_its_product(client: TestClient, session: Session):
    list_id = _list(client)
    _line(session, list_id, "Leche", LECHE, purchased_at=datetime.now(UTC))

    item = _add(client, list_id, "Leche")

    assert item["ean"] == LECHE
    assert _rows(session) == {("leche", ""): ("en:whole-milks", "openfoodfacts")}


@pytest.mark.parametrize(("newer_id", "older_id"), [("a", "b"), ("b", "a")])
def test_the_newest_line_wins_whatever_its_id(
    client: TestClient, session: Session, newer_id: str, older_id: str
):
    list_id = _list(client)
    now = datetime.now(UTC)
    _line(session, list_id, "Leche", LECHE_OTRA, id=newer_id, created_at=now)
    _line(session, list_id, "Leche", LECHE, id=older_id, created_at=now - timedelta(days=1))

    place_from_ean(session, session.get_one(ListItem, older_id))

    assert _rows(session) == {("leche", ""): ("en:skimmed-milks", "openfoodfacts")}


@pytest.mark.parametrize(
    ("winner", "expected"),
    [
        (("en:milks", "typed"), ("en:milks", "typed")),
        (("en:milks", "ai"), ("en:whole-milks", "openfoodfacts")),
    ],
)
def test_a_write_that_loses_the_race_follows_the_source_order(
    client: TestClient,
    session: Session,
    monkeypatch: pytest.MonkeyPatch,
    winner: tuple[str, str],
    expected: tuple[str, str],
):
    list_id = _list(client)
    _line(session, list_id, "Leche", LECHE, id="line")
    _store(session, list_id, "leche", *winner)
    find_row = product_category._row
    lookups = []

    def not_there_at_first(*args):
        lookups.append(args)
        return None if len(lookups) == 1 else find_row(*args)

    monkeypatch.setattr(product_category, "_row", not_there_at_first)

    place_from_ean(session, session.get_one(ListItem, "line"))
    session.commit()

    assert len(lookups) == 2
    assert _rows(session) == {("leche", ""): expected}


def test_a_rebuy_places_its_product(client: TestClient, session: Session):
    list_id = _list(client)
    old = _bought(client, list_id, "Leche", ean=LECHE)
    for row in session.exec(select(ListProduct)).all():
        session.delete(row)
    trip = session.get_one(Purchase, session.get_one(ListItem, old["id"]).purchase_id)
    trip.closed_at = datetime.now(UTC) - timedelta(minutes=1)
    session.add(trip)
    session.commit()

    response = client.post(f"/lists/{list_id}/purchases/{trip.id}/items/{old['id']}/rebuy")

    assert response.status_code == 201
    assert _rows(session) == {("leche", ""): ("en:whole-milks", "openfoodfacts")}


def test_the_fill_places_products_from_cached_eans(client: TestClient, session: Session):
    list_id = _list(client)
    _line(session, list_id, "Leche", LECHE, brand="Pascual")
    _line(session, list_id, "Cosa", NADA)
    _line(session, list_id, "Pan", None)

    assert fill_from_openfoodfacts(session).placed == 1

    assert _rows(session) == {("leche", "pascual"): ("en:whole-milks", "openfoodfacts")}


def test_the_fill_replaces_ai_and_keeps_typed(client: TestClient, session: Session):
    list_id = _list(client)
    _line(session, list_id, "Leche", LECHE)
    _line(session, list_id, "Desnatada", LECHE_OTRA)
    _store(session, list_id, "leche", "en:milks", "ai")
    _store(session, list_id, "desnatada", "en:milks", "typed")

    assert fill_from_openfoodfacts(session).placed == 1

    assert _rows(session) == {
        ("leche", ""): ("en:whole-milks", "openfoodfacts"),
        ("desnatada", ""): ("en:milks", "typed"),
    }


def test_a_second_fill_writes_nothing(client: TestClient, session: Session):
    list_id = _list(client)
    _line(session, list_id, "Leche", LECHE)
    fill_from_openfoodfacts(session)

    assert fill_from_openfoodfacts(session).placed == 0


def test_the_fill_keeps_each_list_apart(client: TestClient, session: Session, second_list):
    list_id = _list(client)
    _line(session, list_id, "Leche", LECHE)
    _line(session, second_list["id"], "Leche", LECHE_OTRA)

    fill_from_openfoodfacts(session)

    session.expire_all()
    by_list = {row.list_id: row.category for row in session.exec(select(ListProduct)).all()}
    assert by_list == {list_id: "en:whole-milks", second_list["id"]: "en:skimmed-milks"}


@pytest.fixture(name="trigger")
def trigger_fixture(session: Session):
    app = FastAPI()
    app.include_router(internal.router)

    def _get_session():
        yield session

    app.dependency_overrides[get_session] = _get_session
    app.dependency_overrides[get_classifier] = lambda: None
    with TestClient(app) as client:
        yield client


def test_classify_is_off_without_a_configured_token(trigger, monkeypatch):
    monkeypatch.setattr(get_settings(), "classify_trigger_token", "")
    resp = trigger.post("/internal/products/classify", headers={"X-Trigger-Token": ""})
    assert resp.status_code == 404


def test_classify_rejects_a_wrong_or_missing_token(trigger, monkeypatch):
    monkeypatch.setattr(get_settings(), "classify_trigger_token", "s3cret")
    assert trigger.post("/internal/products/classify").status_code == 401
    wrong = trigger.post("/internal/products/classify", headers={"X-Trigger-Token": "nope"})
    assert wrong.status_code == 401


def test_the_report_token_does_not_open_classify(trigger, monkeypatch):
    monkeypatch.setattr(get_settings(), "report_trigger_token", "s3cret")
    monkeypatch.setattr(get_settings(), "classify_trigger_token", "other")
    resp = trigger.post("/internal/products/classify", headers={"X-Trigger-Token": "s3cret"})
    assert resp.status_code == 401


def test_classify_fills_from_ean_with_the_right_token(
    trigger, client: TestClient, session: Session, monkeypatch
):
    monkeypatch.setattr(get_settings(), "classify_trigger_token", "s3cret")
    _line(session, _list(client), "Leche", LECHE)

    resp = trigger.post("/internal/products/classify", headers={"X-Trigger-Token": "s3cret"})

    assert resp.status_code == 200
    assert resp.json() == {"placed_from_ean": 1, "placed_by_ai": 0}


def test_another_lists_lines_place_nothing(client: TestClient, session: Session, second_list):
    _add(client, second_list["id"], "Leche", ean=LECHE_OTRA)
    list_id = _list(client)

    _add(client, list_id, "Leche", ean=NADA)

    session.expire_all()
    assert [row.list_id for row in session.exec(select(ListProduct)).all()] == [second_list["id"]]


def test_another_products_lines_place_nothing(client: TestClient, session: Session):
    list_id = _list(client)
    _add(client, list_id, "Yogur", ean=LECHE_OTRA)

    _add(client, list_id, "Leche", ean=NADA)

    assert ("leche", "") not in _rows(session)


def test_a_line_of_another_brand_is_skipped(client: TestClient, session: Session):
    list_id = _list(client)
    _bought(client, list_id, "Leche", ean=LECHE)
    row = session.exec(select(ListProduct)).one()
    row.category, row.category_source = "en:milks", "ai"
    session.commit()
    _bought(client, list_id, "Leche", brand="Pascual", ean=LECHE_OTRA)

    assert _add(client, list_id, "Leche", ean=NADA)["ean"] == NADA

    assert _rows(session)[("leche", "")] == ("en:whole-milks", "openfoodfacts")


def test_a_rename_never_replaces_an_ai_guess(client: TestClient, session: Session):
    list_id = _list(client)
    item = _add(client, list_id, "Lehce")
    _store(session, list_id, "lehce", "en:whole-milks", "typed")
    _store(session, list_id, "leche", "en:milks", "ai")

    client.patch(f"/lists/{list_id}/items/{item['id']}", json={"name": "Leche"})

    assert _rows(session)[("leche", "")] == ("en:milks", "ai")


def test_the_fill_takes_each_products_most_recent_line(client: TestClient, session: Session):
    list_id = _list(client)
    _line(session, list_id, "Leche", LECHE)
    _line(session, list_id, "Leche", LECHE_OTRA)
    _line(session, list_id, "Yogur", LECHE)
    _line(session, list_id, "Yogur", LECHE_OTRA)
    _line(session, list_id, "Batido", LECHE)

    assert fill_from_openfoodfacts(session).placed == 3

    assert _rows(session) == {
        ("leche", ""): ("en:skimmed-milks", "openfoodfacts"),
        ("yogur", ""): ("en:skimmed-milks", "openfoodfacts"),
        ("batido", ""): ("en:whole-milks", "openfoodfacts"),
    }


def test_the_fill_goes_on_past_a_typed_product(client: TestClient, session: Session):
    list_id = _list(client)
    _store(session, list_id, "leche", "en:milks", "typed")
    _line(session, list_id, "Batido", LECHE)
    _line(session, list_id, "Leche", LECHE)
    _line(session, list_id, "Yogur", LECHE)

    assert fill_from_openfoodfacts(session).placed == 2

    assert _rows(session)[("batido", "")] == ("en:whole-milks", "openfoodfacts")
    assert _rows(session)[("yogur", "")] == ("en:whole-milks", "openfoodfacts")


def test_the_fill_goes_on_past_a_product_already_placed(client: TestClient, session: Session):
    list_id = _list(client)
    _store(session, list_id, "leche", "en:whole-milks", "openfoodfacts")
    _line(session, list_id, "Batido", LECHE)
    _line(session, list_id, "Leche", LECHE)
    _line(session, list_id, "Yogur", LECHE)

    assert fill_from_openfoodfacts(session).placed == 2


def test_another_lists_row_is_left_alone(client: TestClient, session: Session, second_list):
    _store(session, second_list["id"], "leche", "en:skimmed-milks", "typed")
    list_id = _list(client)

    _add(client, list_id, "Leche", ean=LECHE)

    session.expire_all()
    rows = {row.list_id: row.category for row in session.exec(select(ListProduct)).all()}
    assert rows == {second_list["id"]: "en:skimmed-milks", list_id: "en:whole-milks"}


def test_a_rename_of_a_branded_product_keeps_its_brand(client: TestClient, session: Session):
    list_id = _list(client)
    item = _add(client, list_id, "Lehce", brand="Pascual")
    session.add(
        ListProduct(
            list_id=list_id,
            name_folded="lehce",
            brand_folded="pascual",
            category="en:milks",
            category_source="ai",
        )
    )
    session.commit()

    client.patch(f"/lists/{list_id}/items/{item['id']}", json={"name": "Leche"})

    assert _rows(session)[("leche", "pascual")] == ("en:milks", "ai")
