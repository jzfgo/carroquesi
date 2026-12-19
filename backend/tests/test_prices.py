from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from app.db.models import ListItem as DBListItem


def _make_list(client):
    return client.post("/lists", json={"name": "Shopping"}).json()


def _make_item(client, list_id, name="Leche", ean=None, brand=None):
    body = {"name": name}
    if ean:
        body["ean"] = ean
    if brand:
        body["brand"] = brand
    return client.post(f"/lists/{list_id}/items", json=body).json()


def _set_price(client, list_id, item_id, amount, store=None, price_per=None):
    return client.post(
        f"/lists/{list_id}/items/{item_id}/prices",
        json={"amount": amount, "store": store, "price_per": price_per},
    )


def test_post_price_creates(client: TestClient):
    lst = _make_list(client)
    item = _make_item(client, lst["id"], ean="8410188082498")

    resp = _set_price(client, lst["id"], item["id"], 0.89, store="Mercadona")
    assert resp.status_code == 201
    data = resp.json()
    assert data["amount"] == 0.89
    assert data["store"] == "Mercadona"
    assert data["price_per"] is None


def test_post_price_sets_item_fields(client: TestClient):
    lst = _make_list(client)
    item = _make_item(client, lst["id"])
    _set_price(client, lst["id"], item["id"], 1.29, store="Lidl")

    resp = client.get(f"/lists/{lst['id']}/items")
    updated = next(i for i in resp.json() if i["id"] == item["id"])
    assert updated["price"] == 1.29
    assert updated["price_store"] == "Lidl"


def test_post_price_conflict_if_already_set(client: TestClient):
    lst = _make_list(client)
    item = _make_item(client, lst["id"])
    _set_price(client, lst["id"], item["id"], 1.00)

    resp = _set_price(client, lst["id"], item["id"], 2.00)
    assert resp.status_code == 409


def test_post_price_non_member_forbidden(client: TestClient, other_client: TestClient):
    lst = _make_list(client)
    item = _make_item(client, lst["id"])
    resp = other_client.post(
        f"/lists/{lst['id']}/items/{item['id']}/prices",
        json={"amount": 1.0},
    )
    assert resp.status_code == 403


def test_patch_price_updates(client: TestClient):
    lst = _make_list(client)
    item = _make_item(client, lst["id"])
    _set_price(client, lst["id"], item["id"], 1.00, store="Lidl")

    resp = client.patch(
        f"/lists/{lst['id']}/items/{item['id']}/prices",
        json={"amount": 1.50, "store": "Carrefour"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["amount"] == 1.50
    assert data["store"] == "Carrefour"


def test_patch_price_updates_item_fields(client: TestClient):
    lst = _make_list(client)
    item = _make_item(client, lst["id"])
    _set_price(client, lst["id"], item["id"], 1.00)

    client.patch(
        f"/lists/{lst['id']}/items/{item['id']}/prices",
        json={"amount": 2.00, "store": "Mercadona"},
    )
    resp = client.get(f"/lists/{lst['id']}/items")
    updated = next(i for i in resp.json() if i["id"] == item["id"])
    assert updated["price"] == 2.00
    assert updated["price_store"] == "Mercadona"


def test_patch_price_not_found_if_no_price(client: TestClient):
    lst = _make_list(client)
    item = _make_item(client, lst["id"])

    resp = client.patch(
        f"/lists/{lst['id']}/items/{item['id']}/prices",
        json={"amount": 1.00},
    )
    assert resp.status_code == 404


def test_patch_price_non_member_forbidden(client: TestClient, other_client: TestClient):
    lst = _make_list(client)
    item = _make_item(client, lst["id"])
    _set_price(client, lst["id"], item["id"], 1.00)

    resp = other_client.patch(
        f"/lists/{lst['id']}/items/{item['id']}/prices",
        json={"amount": 2.00},
    )
    assert resp.status_code == 403


def test_price_history_spans_formats_of_one_product(client: TestClient):
    lst = _make_list(client)
    single = _make_item(client, lst["id"], name="Agua", brand="Bezoya", ean="8410188011111")
    client.patch(f"/lists/{lst['id']}/items/{single['id']}", json={"purchased": True})
    pack = _make_item(client, lst["id"], name="Agua", brand="Bezoya", ean="8410188011128")
    client.patch(f"/lists/{lst['id']}/items/{pack['id']}", json={"purchased": True})
    typed = _make_item(client, lst["id"], name="Agua", brand="Bezoya")

    _set_price(client, lst["id"], single["id"], 0.65, store="Mercadona")
    _set_price(client, lst["id"], pack["id"], 3.48, store="Carrefour")
    _set_price(client, lst["id"], typed["id"], 0.70, store="Lidl")

    resp = client.get(f"/lists/{lst['id']}/items/{pack['id']}/prices")
    assert resp.status_code == 200
    stores = {e["store"] for e in resp.json()["entries"]}
    assert stores == {"Mercadona", "Carrefour", "Lidl"}


def test_price_history_does_not_group_by_ean(client: TestClient):
    ean = "8410188011135"
    lst = _make_list(client)
    item1 = _make_item(client, lst["id"], name="Aceite", ean=ean)
    client.patch(f"/lists/{lst['id']}/items/{item1['id']}", json={"purchased": True})
    item2 = _make_item(client, lst["id"], name="Aceite extra", ean=ean)

    _set_price(client, lst["id"], item1["id"], 4.20, store="Mercadona")
    _set_price(client, lst["id"], item2["id"], 4.50, store="Carrefour")

    resp = client.get(f"/lists/{lst['id']}/items/{item1['id']}/prices")
    assert {e["store"] for e in resp.json()["entries"]} == {"Mercadona"}


def test_price_history_entry_carries_the_pack_format(client: TestClient):
    lst = _make_list(client)
    item = _make_item(client, lst["id"], name="Agua")
    pack = {"count": 6, "content": 1.5, "unit": "l", "container": None}
    client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"pack": pack})
    _set_price(client, lst["id"], item["id"], 3.48)

    entries = client.get(f"/lists/{lst['id']}/items/{item['id']}/prices").json()["entries"]
    assert entries[0]["pack"] == pack


def test_get_price_history_this_list_by_name_brand(client: TestClient):
    lst = _make_list(client)
    item1 = _make_item(client, lst["id"], name="Pan integral", brand="Bimbo")
    client.patch(f"/lists/{lst['id']}/items/{item1['id']}", json={"purchased": True})
    item2 = _make_item(client, lst["id"], name="Pan integral", brand="Bimbo")

    _set_price(client, lst["id"], item1["id"], 1.20, store="Lidl")
    _set_price(client, lst["id"], item2["id"], 1.35, store="Mercadona")

    resp = client.get(f"/lists/{lst['id']}/items/{item1['id']}/prices")
    assert resp.status_code == 200
    stores = {e["store"] for e in resp.json()["entries"]}
    assert stores == {"Lidl", "Mercadona"}


def test_get_price_history_excludes_items_without_price(client: TestClient):
    ean = "8410188099999"
    lst = _make_list(client)
    item1 = _make_item(client, lst["id"], name="Leche", ean=ean)
    _make_item(client, lst["id"], name="Leche entera", ean=ean)

    _set_price(client, lst["id"], item1["id"], 0.89)

    resp = client.get(f"/lists/{lst['id']}/items/{item1['id']}/prices")
    assert resp.status_code == 200
    assert len(resp.json()["entries"]) == 1


def test_price_history_entry_includes_purchased_at_for_purchased_item(client: TestClient):
    lst = _make_list(client)
    item = _make_item(client, lst["id"])
    client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True})
    _set_price(client, lst["id"], item["id"], 1.99, store="Mercadona")

    resp = client.get(f"/lists/{lst['id']}/items/{item['id']}/prices")
    assert resp.status_code == 200
    entries = resp.json()["entries"]
    assert len(entries) == 1
    assert entries[0]["purchased_at"] is not None
    from datetime import datetime

    datetime.fromisoformat(entries[0]["purchased_at"])
    assert entries[0]["purchased_at"].endswith("Z")


def test_price_history_entry_purchased_at_is_null_for_unpurchased_item(client: TestClient):
    lst = _make_list(client)
    item = _make_item(client, lst["id"])
    _set_price(client, lst["id"], item["id"], 2.50, store="Lidl")

    resp = client.get(f"/lists/{lst['id']}/items/{item['id']}/prices")
    assert resp.status_code == 200
    entries = resp.json()["entries"]
    assert len(entries) == 1
    assert entries[0]["purchased_at"] is None


def test_delete_price_clears_fields(client: TestClient):
    lst = _make_list(client)
    item = _make_item(client, lst["id"])
    _set_price(client, lst["id"], item["id"], 1.99, store="Mercadona")

    resp = client.delete(f"/lists/{lst['id']}/items/{item['id']}/prices")
    assert resp.status_code == 204

    items = client.get(f"/lists/{lst['id']}/items").json()
    updated = next(i for i in items if i["id"] == item["id"])
    assert updated["price"] is None
    assert updated["price_per"] is None
    assert updated["price_store"] is None


def test_delete_price_non_member_forbidden(client: TestClient, other_client: TestClient):
    lst = _make_list(client)
    item = _make_item(client, lst["id"])
    _set_price(client, lst["id"], item["id"], 1.99)

    resp = other_client.delete(f"/lists/{lst['id']}/items/{item['id']}/prices")
    assert resp.status_code == 403


def test_delete_price_404_if_no_price(client: TestClient):
    lst = _make_list(client)
    item = _make_item(client, lst["id"])

    resp = client.delete(f"/lists/{lst['id']}/items/{item['id']}/prices")
    assert resp.status_code == 404


def _tear_off_trip(session, item_id, *, tear_off=None, closed_at=None):
    from app.db.models import Purchase

    db_item = session.get_one(DBListItem, item_id)
    session.refresh(db_item)
    trip = session.get_one(Purchase, db_item.purchase_id)
    if tear_off is not None:
        trip.tears_off_at = tear_off
    if closed_at is not None:
        trip.closed_at = closed_at
    session.add(trip)
    session.commit()
    return trip


def test_delete_price_422_after_the_trip_tore_off(client: TestClient, session):
    lst = _make_list(client)
    item = _make_item(client, lst["id"])
    _set_price(client, lst["id"], item["id"], 1.99)
    client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True})
    now = datetime.now(UTC)
    _tear_off_trip(session, item["id"], tear_off=now - timedelta(hours=1))

    resp = client.delete(f"/lists/{lst['id']}/items/{item['id']}/prices")
    assert resp.status_code == 422


def test_delete_price_422_when_the_trip_closed_before_a_future_tear_off(
    client: TestClient, session
):
    lst = _make_list(client)
    item = _make_item(client, lst["id"])
    _set_price(client, lst["id"], item["id"], 1.99)
    client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True})
    now = datetime.now(UTC)
    trip = _tear_off_trip(session, item["id"], closed_at=now - timedelta(hours=1))
    assert trip.tears_off_at > now

    resp = client.delete(f"/lists/{lst['id']}/items/{item['id']}/prices")
    assert resp.status_code == 422


def test_delete_price_422_when_the_purchased_items_trip_is_missing(client: TestClient, session):
    lst = _make_list(client)
    item = _make_item(client, lst["id"])
    _set_price(client, lst["id"], item["id"], 1.99)
    client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True})

    db_item = session.get_one(DBListItem, item["id"])
    session.refresh(db_item)
    db_item.purchase_id = None
    session.add(db_item)
    session.commit()

    resp = client.delete(f"/lists/{lst['id']}/items/{item['id']}/prices")
    assert resp.status_code == 422


def test_delete_price_204_while_the_trip_is_open(client: TestClient):
    lst = _make_list(client)
    item = _make_item(client, lst["id"])
    _set_price(client, lst["id"], item["id"], 1.99)
    client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True})

    resp = client.delete(f"/lists/{lst['id']}/items/{item['id']}/prices")
    assert resp.status_code == 204


def _set_trip_store(session, item_id, store):
    from app.db.models import Purchase

    db_item = session.get_one(DBListItem, item_id)
    session.refresh(db_item)
    trip = session.get_one(Purchase, db_item.purchase_id)
    trip.store = store
    session.add(trip)
    session.commit()
    return trip


def _insert_row(session, list_id, added_by, **fields):
    row = DBListItem(list_id=list_id, added_by=added_by, **fields)
    session.add(row)
    session.commit()
    session.refresh(row)
    return row


def _insert_trip(session, list_id, store):
    from app.db.models import Purchase

    trip = Purchase(
        list_id=list_id,
        tears_off_at=datetime.now(UTC) + timedelta(days=1),
        store=store,
    )
    session.add(trip)
    session.commit()
    session.refresh(trip)
    return trip


def test_sin_precio_purchase_line_appears_in_history(client: TestClient, session):
    lst = _make_list(client)
    item = _make_item(client, lst["id"], name="Leche", ean="8410188100001")
    client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True})
    _set_trip_store(session, item["id"], "Mercadona")

    resp = client.get(f"/lists/{lst['id']}/items/{item['id']}/prices")
    assert resp.status_code == 200
    entries = resp.json()["entries"]
    assert len(entries) == 1
    assert entries[0]["is_sin_precio"] is True
    assert entries[0]["amount"] is None
    assert entries[0]["store"] == "Mercadona"


def test_pending_never_bought_row_is_excluded(client: TestClient, session, user):
    ean = "8410188100002"
    lst = _make_list(client)
    item1 = _make_item(client, lst["id"], name="Leche", ean=ean)
    _insert_row(session, lst["id"], user.id, name="Leche entera", ean=ean)
    _set_price(client, lst["id"], item1["id"], 0.89)

    resp = client.get(f"/lists/{lst['id']}/items/{item1['id']}/prices")
    assert resp.status_code == 200
    entries = resp.json()["entries"]
    assert len(entries) == 1
    assert entries[0]["is_sin_precio"] is False


def test_manually_logged_price_is_not_sin_precio(client: TestClient):
    lst = _make_list(client)
    item = _make_item(client, lst["id"])
    _set_price(client, lst["id"], item["id"], 2.50, store="Lidl")

    resp = client.get(f"/lists/{lst['id']}/items/{item['id']}/prices")
    assert resp.status_code == 200
    entries = resp.json()["entries"]
    assert len(entries) == 1
    assert entries[0]["is_sin_precio"] is False
    assert entries[0]["amount"] == 2.50
    assert entries[0]["store"] == "Lidl"


def test_sin_precio_store_comes_from_the_trip(client: TestClient, session, user):
    ean = "8410188100003"
    lst = _make_list(client)
    priced = _make_item(client, lst["id"], name="Aceite", ean=ean)
    _set_price(client, lst["id"], priced["id"], 4.20, store="Carrefour")
    trip = _insert_trip(session, lst["id"], "Alcampo")
    _insert_row(
        session,
        lst["id"],
        user.id,
        name="Aceite",
        ean=ean,
        purchase_id=trip.id,
        purchased_at=datetime.now(UTC),
    )

    resp = client.get(f"/lists/{lst['id']}/items/{priced['id']}/prices")
    assert resp.status_code == 200
    entries = resp.json()["entries"]
    by_store = {e["store"]: e for e in entries}
    assert by_store["Carrefour"]["is_sin_precio"] is False
    assert by_store["Alcampo"]["is_sin_precio"] is True
    assert by_store["Alcampo"]["amount"] is None


def test_price_history_orders_dated_rows_before_dateless(client: TestClient):
    ean = "8410188100005"
    lst = _make_list(client)
    dated = _make_item(client, lst["id"], name="Pan", ean=ean)
    client.patch(f"/lists/{lst['id']}/items/{dated['id']}", json={"purchased": True})
    _set_price(client, lst["id"], dated["id"], 1.10, store="Mercadona")
    manual = _make_item(client, lst["id"], name="Pan", ean=ean)
    _set_price(client, lst["id"], manual["id"], 1.30, store="Lidl")

    entries = client.get(f"/lists/{lst['id']}/items/{dated['id']}/prices").json()["entries"]
    assert entries[0]["purchased_at"] is not None
    assert entries[-1]["purchased_at"] is None


def test_price_history_entry_includes_quantity(client: TestClient):
    lst = _make_list(client)
    item = client.post(
        f"/lists/{lst['id']}/items",
        json={"name": "Fresas", "quantity": "500g"},
    ).json()
    _set_price(client, lst["id"], item["id"], 1.50, store="Mercadona")

    resp = client.get(f"/lists/{lst['id']}/items/{item['id']}/prices")
    assert resp.status_code == 200
    entries = resp.json()["entries"]
    assert len(entries) == 1
    assert entries[0]["quantity"] == "500g"


def test_price_endpoints_404_for_an_item_of_another_list(client: TestClient):
    lst = _make_list(client)
    other = client.post("/lists", json={"name": "Otra"}).json()
    item = _make_item(client, other["id"])
    _set_price(client, other["id"], item["id"], 1.00)

    base = f"/lists/{lst['id']}/items/{item['id']}/prices"
    assert client.get(base).status_code == 404
    assert client.patch(base, json={"amount": 2.00}).status_code == 404
    assert client.delete(base).status_code == 404
    assert client.post(base, json={"amount": 2.00}).status_code == 404


def test_price_per_is_written_and_returned(client: TestClient):
    lst = _make_list(client)
    item = _make_item(client, lst["id"])

    created = _set_price(client, lst["id"], item["id"], 2.40, price_per="KILOGRAM").json()
    assert created["price_per"] == "KILOGRAM"
    updated = client.patch(
        f"/lists/{lst['id']}/items/{item['id']}/prices",
        json={"amount": 2.60, "price_per": "KILOGRAM"},
    ).json()
    assert updated["price_per"] == "KILOGRAM"

    entries = client.get(f"/lists/{lst['id']}/items/{item['id']}/prices").json()["entries"]
    assert entries[0]["price_per"] == "KILOGRAM"


def test_delete_price_clears_the_reduced_flag(client: TestClient, session):
    lst = _make_list(client)
    item = _make_item(client, lst["id"])
    _set_price(client, lst["id"], item["id"], 1.99)
    row = session.get_one(DBListItem, item["id"])
    row.price_reduced = True
    row.price_before = 2.50
    session.add(row)
    session.commit()

    assert client.delete(f"/lists/{lst['id']}/items/{item['id']}/prices").status_code == 204

    session.refresh(row)
    assert row.price_reduced is False
    assert row.price_before is None


def test_a_priced_purchase_is_not_sin_precio(client: TestClient):
    lst = _make_list(client)
    item = _make_item(client, lst["id"])
    client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"purchased": True})
    _set_price(client, lst["id"], item["id"], 1.10)

    entries = client.get(f"/lists/{lst['id']}/items/{item['id']}/prices").json()["entries"]
    assert len(entries) == 1
    assert entries[0]["is_sin_precio"] is False


def test_price_history_leaves_out_my_other_lists(client: TestClient):
    lst = _make_list(client)
    item = _make_item(client, lst["id"], name="Aceite")
    _set_price(client, lst["id"], item["id"], 4.50, store="Mercadona")
    other = client.post("/lists", json={"name": "Otra"}).json()
    elsewhere = _make_item(client, other["id"], name="Aceite")
    _set_price(client, other["id"], elsewhere["id"], 5.00, store="Carrefour")

    url = f"/lists/{lst['id']}/items/{item['id']}/prices"
    assert {e["store"] for e in client.get(url).json()["entries"]} == {"Mercadona"}


def test_price_history_orders_dated_rows_oldest_first(client: TestClient, session, user):
    lst = _make_list(client)
    base = datetime(2026, 3, 10, 12, tzinfo=UTC)
    for suffix, days, amount in (("a", 0, 1.20), ("b", 5, 1.30), ("c", -5, 1.10)):
        _insert_row(
            session,
            lst["id"],
            user.id,
            id=f"00000000-0000-0000-0000-00000000000{suffix}",
            name="Pan",
            price=amount,
            purchased_at=base + timedelta(days=days),
        )

    entries = client.get(
        f"/lists/{lst['id']}/items/00000000-0000-0000-0000-00000000000a/prices"
    ).json()["entries"]
    assert [e["amount"] for e in entries] == [1.10, 1.20, 1.30]


def test_price_history_ignores_case_and_accents_in_name_and_brand(client: TestClient):
    lst = _make_list(client)
    first = _make_item(client, lst["id"], name="Plátanos", brand="Canarias")
    client.patch(f"/lists/{lst['id']}/items/{first['id']}", json={"purchased": True})
    second = _make_item(client, lst["id"], name="platanos", brand="CANARIAS")
    _set_price(client, lst["id"], first["id"], 1.99, store="Mercadona")
    _set_price(client, lst["id"], second["id"], 2.10, store="Lidl")

    entries = client.get(f"/lists/{lst['id']}/items/{second['id']}/prices").json()["entries"]
    assert {e["store"] for e in entries} == {"Mercadona", "Lidl"}


def test_price_history_treats_a_blank_brand_as_no_brand(client: TestClient, session, user):
    lst = _make_list(client)
    base = datetime(2026, 3, 10, 12, tzinfo=UTC)
    for suffix, brand, store in (("a", None, "Mercadona"), ("b", "", "Lidl"), ("c", "  ", "Dia")):
        _insert_row(
            session,
            lst["id"],
            user.id,
            id=f"00000000-0000-0000-0000-00000000000{suffix}",
            name="Pan",
            brand=brand,
            price=1.20,
            price_store=store,
            purchased_at=base,
        )

    entries = client.get(
        f"/lists/{lst['id']}/items/00000000-0000-0000-0000-00000000000a/prices"
    ).json()["entries"]
    assert {e["store"] for e in entries} == {"Mercadona", "Lidl", "Dia"}


def test_price_history_keeps_a_brand_apart(client: TestClient):
    lst = _make_list(client)
    own = _make_item(client, lst["id"], name="Leche", brand="Hacendado")
    client.patch(f"/lists/{lst['id']}/items/{own['id']}", json={"purchased": True})
    _set_price(client, lst["id"], own["id"], 0.89, store="Mercadona")
    other = _make_item(client, lst["id"], name="Leche", brand="Pascual")
    client.patch(f"/lists/{lst['id']}/items/{other['id']}", json={"purchased": True})
    _set_price(client, lst["id"], other["id"], 1.25, store="Carrefour")

    entries = client.get(f"/lists/{lst['id']}/items/{own['id']}/prices").json()["entries"]
    assert {e["store"] for e in entries} == {"Mercadona"}


def test_price_history_never_shows_another_household(client: TestClient, other_client: TestClient):
    lst_alice = _make_list(client)
    item_alice = _make_item(client, lst_alice["id"], name="Leche")
    _set_price(client, lst_alice["id"], item_alice["id"], 0.89, store="Mercadona")
    lst_bob = _make_list(other_client)
    item_bob = _make_item(other_client, lst_bob["id"], name="Leche")
    other_client.post(
        f"/lists/{lst_bob['id']}/items/{item_bob['id']}/prices",
        json={"amount": 0.79, "store": "Lidl"},
    )

    url = f"/lists/{lst_alice['id']}/items/{item_alice['id']}/prices?scope=all"
    assert {e["store"] for e in client.get(url).json()["entries"]} == {"Mercadona"}


def test_price_history_leaves_out_a_pending_line_without_price(client: TestClient):
    lst = _make_list(client)
    bought = _make_item(client, lst["id"], name="Café")
    client.patch(f"/lists/{lst['id']}/items/{bought['id']}", json={"purchased": True})
    _set_price(client, lst["id"], bought["id"], 3.20, store="Mercadona")
    pending = _make_item(client, lst["id"], name="Café")

    entries = client.get(f"/lists/{lst['id']}/items/{pending['id']}/prices").json()["entries"]
    assert [e["store"] for e in entries] == ["Mercadona"]
