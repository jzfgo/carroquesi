import pytest

from app.db.models import Category, ListProduct
from app.services.fold import product_key

WHOLE = "en:whole-milks"


@pytest.fixture(autouse=True)
def vocabulary(session):
    session.add(Category(id=WHOLE, name_es="Leche entera", taxonomy="food"))
    session.add(Category(id="en:waters", name_es="Aguas", taxonomy="food"))
    session.commit()


@pytest.fixture(name="list_id")
def list_id_fixture(client):
    return client.post("/lists", json={"name": "Casa"}).json()["id"]


def _buy(client, list_id, name, brand, amount, store):
    item = client.post(
        f"/lists/{list_id}/items",
        json={"name": name, "brand": brand, "price": amount, "price_store": store},
    ).json()
    client.patch(f"/lists/{list_id}/items/{item['id']}", json={"purchased": True})
    return item["id"]


def _place(session, list_id, name, brand, category, source="typed"):
    folded_name, folded_brand = product_key(name, brand)
    session.add(
        ListProduct(
            list_id=list_id,
            name_folded=folded_name,
            brand_folded=folded_brand,
            category=category,
            category_source=source,
        )
    )
    session.commit()


def _history(client, list_id, item_id):
    response = client.get(f"/lists/{list_id}/items/{item_id}/prices")
    assert response.status_code == 200
    return response.json()


def test_two_brands_of_a_category_share_a_history_from_either_sheet(client, session, list_id):
    rio = _buy(client, list_id, "Leche entera", "Río", 1.02, "Ahorramas")
    pascual = _buy(client, list_id, "Leche", "Pascual", 1.79, "Mercadona")
    _place(session, list_id, "Leche entera", "Río", WHOLE)
    _place(session, list_id, "Leche", "Pascual", WHOLE)

    for item_id, own in ((rio, "Río"), (pascual, "Pascual")):
        history = _history(client, list_id, item_id)
        assert history["category"] == {"id": WHOLE, "name": "Leche entera"}
        assert {(e["name"], e["brand"], e["amount"]) for e in history["entries"]} == {
            ("Leche entera", "Río", 1.02),
            ("Leche", "Pascual", 1.79),
        }
        assert [e["brand"] for e in history["entries"] if e["own"]] == [own]


def test_every_entry_names_the_line_it_comes_from(client, session, list_id):
    rio = _buy(client, list_id, "Leche entera", "Río", 1.02, "Ahorramas")
    pascual = _buy(client, list_id, "Leche", "Pascual", 1.79, "Mercadona")
    _place(session, list_id, "Leche entera", "Río", WHOLE)
    _place(session, list_id, "Leche", "Pascual", WHOLE)

    entries = _history(client, list_id, rio)["entries"]
    assert {(e["item_id"], e["brand"]) for e in entries} == {(rio, "Río"), (pascual, "Pascual")}


def test_a_guessed_category_counts_like_any_other(client, session, list_id):
    rio = _buy(client, list_id, "Leche entera", "Río", 1.02, "Ahorramas")
    _buy(client, list_id, "Leche", "Pascual", 1.79, "Mercadona")
    _place(session, list_id, "Leche entera", "Río", WHOLE, "ai")
    _place(session, list_id, "Leche", "Pascual", WHOLE, "ai")

    history = _history(client, list_id, rio)
    assert history["category"]["id"] == WHOLE
    assert sorted(e["brand"] for e in history["entries"]) == ["Pascual", "Río"]


def test_a_purchase_with_no_price_of_another_product_is_listed(client, session, list_id):
    rio = _buy(client, list_id, "Leche entera", "Río", 1.02, "Ahorramas")
    pascual = client.post(
        f"/lists/{list_id}/items", json={"name": "Leche", "brand": "Pascual"}
    ).json()
    client.patch(f"/lists/{list_id}/items/{pascual['id']}", json={"purchased": True})
    _place(session, list_id, "Leche entera", "Río", WHOLE)
    _place(session, list_id, "Leche", "Pascual", WHOLE)

    other = next(e for e in _history(client, list_id, rio)["entries"] if not e["own"])
    assert (other["brand"], other["amount"], other["is_sin_precio"]) == ("Pascual", None, True)


def test_own_ignores_case_and_accents(client, session, list_id):
    rio = _buy(client, list_id, "Leche entera", "Río", 1.02, "Ahorramas")
    _buy(client, list_id, "LECHE ENTERA", "rio", 1.05, "Ahorramas")
    _place(session, list_id, "Leche entera", "Río", WHOLE)

    entries = _history(client, list_id, rio)["entries"]
    assert sorted((e["brand"], e["own"]) for e in entries) == [("Río", True), ("rio", True)]


def test_a_brand_with_no_category_stays_out(client, session, list_id):
    rio = _buy(client, list_id, "Leche entera", "Río", 1.02, "Ahorramas")
    _buy(client, list_id, "Leche entera", "Pascual", 1.79, "Mercadona")
    _place(session, list_id, "Leche entera", "Río", WHOLE)

    assert [e["brand"] for e in _history(client, list_id, rio)["entries"]] == ["Río"]


def test_another_category_stays_out(client, session, list_id):
    milk = _buy(client, list_id, "Leche", None, 1.02, "Ahorramas")
    _buy(client, list_id, "Agua", None, 0.5, "Ahorramas")
    _place(session, list_id, "Leche", None, WHOLE)
    _place(session, list_id, "Agua", None, "en:waters")

    assert [e["name"] for e in _history(client, list_id, milk)["entries"]] == ["Leche"]


def test_a_product_with_no_category_keeps_its_own_history(client, list_id):
    rio = _buy(client, list_id, "Leche entera", "Río", 1.02, "Ahorramas")
    _buy(client, list_id, "Leche entera", "Pascual", 1.79, "Mercadona")

    history = _history(client, list_id, rio)
    assert history["category"] is None
    assert [(e["brand"], e["own"]) for e in history["entries"]] == [("Río", True)]


def test_a_category_outside_the_vocabulary_counts_as_none(client, session, list_id):
    rio = _buy(client, list_id, "Leche entera", "Río", 1.02, "Ahorramas")
    _buy(client, list_id, "Leche entera", "Pascual", 1.79, "Mercadona")
    _place(session, list_id, "Leche entera", "Río", "en:gone")
    _place(session, list_id, "Leche entera", "Pascual", "en:gone")

    history = _history(client, list_id, rio)
    assert history["category"] is None
    assert [e["brand"] for e in history["entries"]] == ["Río"]


def test_the_category_never_reaches_another_list(client, session, list_id):
    other = client.post("/lists", json={"name": "Playa"}).json()["id"]
    rio = _buy(client, list_id, "Leche entera", "Río", 1.02, "Ahorramas")
    _buy(client, other, "Leche entera", "Pascual", 1.79, "Mercadona")
    _place(session, list_id, "Leche entera", "Río", WHOLE)
    _place(session, other, "Leche entera", "Pascual", WHOLE)

    history = _history(client, list_id, rio)
    assert [e["brand"] for e in history["entries"]] == ["Río"]
    assert history["store_order"] == ["ahorramas"]


def test_a_brand_another_list_placed_stays_out(client, session, list_id):
    other = client.post("/lists", json={"name": "Playa"}).json()["id"]
    rio = _buy(client, list_id, "Leche entera", "Río", 1.02, "Ahorramas")
    _buy(client, list_id, "Leche entera", "Pascual", 1.79, "Mercadona")
    _place(session, list_id, "Leche entera", "Río", WHOLE)
    _place(session, other, "Leche entera", "Pascual", WHOLE)

    assert [e["brand"] for e in _history(client, list_id, rio)["entries"]] == ["Río"]


def test_stores_rank_by_purchases_in_the_whole_list_by_key(client, list_id):
    milk = _buy(client, list_id, "Leche", None, 1.02, "Lidl")
    _buy(client, list_id, "Agua", None, 0.5, "Aldi")
    _buy(client, list_id, "Pan", None, 0.5, "Mercadona")
    _buy(client, list_id, "Café", None, 0.5, "MERCADONA ")

    assert _history(client, list_id, milk)["store_order"] == ["mercadona", "aldi", "lidl"]


def test_a_blank_store_takes_no_rank(client, list_id):
    milk = _buy(client, list_id, "Leche", None, 1.02, "Lidl")
    _buy(client, list_id, "Agua", None, 0.5, "")
    _buy(client, list_id, "Pan", None, 0.5, " ")

    assert _history(client, list_id, milk)["store_order"] == ["lidl"]


def test_the_trip_store_counts_when_the_line_has_none(client, session, list_id):
    from sqlmodel import select

    from app.db.models import Purchase

    milk = _buy(client, list_id, "Leche", None, 1.02, None)
    purchase = session.exec(select(Purchase)).one()
    purchase.store = "Eroski"
    session.add(purchase)
    session.commit()

    history = _history(client, list_id, milk)
    assert history["store_order"] == ["eroski"]
    assert history["entries"][0]["store"] == "Eroski"
