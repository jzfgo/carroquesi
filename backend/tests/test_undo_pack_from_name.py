from fastapi.testclient import TestClient
from sqlmodel import Session

from app.db.models import ListItem, Purchase
from app.services.pack_from_name import drop_format_when_weighed

EAN = "8410188011128"
MALLA = {"count": 1, "content": None, "unit": None, "container": "malla"}


def _list(client: TestClient) -> dict:
    return client.post("/lists", json={"name": "Compra"}).json()


def _item(client: TestClient, list_id: str, name: str, **body) -> dict:
    return client.post(f"/lists/{list_id}/items", json={"name": name, **body}).json()


def _patch(client: TestClient, list_id: str, item_id: str, body: dict):
    return client.patch(f"/lists/{list_id}/items/{item_id}", json=body)


def _undo(client: TestClient, list_id: str, item_id: str):
    return _patch(client, list_id, item_id, {"undo_pack_from_name": True})


def test_a_cut_keeps_the_name_as_it_was_typed(client: TestClient):
    lst = _list(client)

    item = _item(client, lst["id"], "Medias de malla")

    assert item["name"] == "Medias"
    assert item["pack"] == MALLA
    assert item["name_as_entered"] == "Medias de malla"


def test_undoing_puts_the_text_back_and_empties_the_format(client: TestClient, session: Session):
    lst = _list(client)
    item = _item(client, lst["id"], "Medias de malla")

    response = _undo(client, lst["id"], item["id"])

    assert response.status_code == 200
    body = response.json()
    assert body["name"] == "Medias de malla"
    assert body["pack"] is None
    assert body["pack_source"] is None
    assert body["pack_container_source"] is None
    assert body["name_as_entered"] is None
    assert session.get_one(ListItem, item["id"]).pack_from_name_disabled is True


def test_undoing_gives_back_the_size_too(client: TestClient):
    lst = _list(client)
    item = _item(client, lst["id"], "Leche entera Brik 1l")

    body = _undo(client, lst["id"], item["id"]).json()

    assert body["name"] == "Leche entera Brik 1l"
    assert body["pack"] is None


def test_undoing_keeps_the_barcode(client: TestClient):
    lst = _list(client)
    item = _item(client, lst["id"], "Medias de malla", ean=EAN)

    body = _undo(client, lst["id"], item["id"]).json()

    assert body["ean"] == EAN


def test_undoing_keeps_a_typed_container(client: TestClient):
    lst = _list(client)
    item = _item(client, lst["id"], "Leche 1l", pack={"container": "brik"})
    assert item["name"] == "Leche"

    body = _undo(client, lst["id"], item["id"]).json()

    assert body["name"] == "Leche 1l"
    assert body["pack"] == {**MALLA, "container": "brik"}
    assert body["pack_source"] == "manual"
    assert body["pack_container_source"] == "manual"


def test_a_rename_after_undoing_leaves_the_word_in_the_name(client: TestClient):
    lst = _list(client)
    item = _item(client, lst["id"], "Medias de malla")
    _undo(client, lst["id"], item["id"])

    body = _patch(client, lst["id"], item["id"], {"name": "Medias de malla 1l"}).json()

    assert body["name"] == "Medias de malla 1l"
    assert body["pack"] is None


def test_a_rename_with_no_new_cut_forgets_the_typed_name(client: TestClient):
    lst = _list(client)
    item = _item(client, lst["id"], "Medias de malla")

    body = _patch(client, lst["id"], item["id"], {"name": "Calcetines"}).json()

    assert body["pack"] == MALLA
    assert body["name_as_entered"] is None
    assert _undo(client, lst["id"], item["id"]).status_code == 409


def test_a_rename_with_a_new_cut_keeps_the_new_typed_name(client: TestClient):
    lst = _list(client)
    item = _item(client, lst["id"], "Medias de malla")

    body = _patch(client, lst["id"], item["id"], {"name": "Agua 6x1,5L"}).json()

    assert body["name"] == "Agua"
    assert body["name_as_entered"] == "Agua 6x1,5L"


def test_undoing_a_format_that_did_not_come_from_the_name_is_refused(client: TestClient):
    lst = _list(client)
    item = _item(client, lst["id"], "Medias", pack={"container": "malla"})

    assert _undo(client, lst["id"], item["id"]).status_code == 409


def test_undoing_on_a_purchased_line_is_a_correction(client: TestClient, session: Session):
    lst = _list(client)
    item = _item(client, lst["id"], "Medias de malla")
    _patch(client, lst["id"], item["id"], {"purchased": True})
    stamped = session.get_one(ListItem, item["id"]).updated_at

    _undo(client, lst["id"], item["id"])

    row = session.get_one(ListItem, item["id"])
    session.refresh(row)
    assert row.name == "Medias de malla"
    assert row.updated_at == stamped


def test_closing_a_trip_can_undo_the_cut(client: TestClient, session: Session):
    lst = _list(client)
    item = _item(client, lst["id"], "Medias de malla", ean=EAN)
    _patch(client, lst["id"], item["id"], {"purchased": True})

    response = client.post(
        f"/lists/{lst['id']}/purchases/close",
        json={
            "store": "Mercadona",
            "lines": [
                {"item_id": item["id"], "name": "Medias de malla", "undo_pack_from_name": True}
            ],
        },
    )

    assert response.status_code == 200
    row = session.get_one(ListItem, item["id"])
    session.refresh(row)
    assert row.name == "Medias de malla"
    assert row.pack is None
    assert row.ean == EAN
    assert row.pack_from_name_disabled is True


def test_a_close_with_nothing_to_undo_is_refused_and_changes_nothing(
    client: TestClient, session: Session
):
    lst = _list(client)
    item = _item(client, lst["id"], "Medias de malla")
    _patch(client, lst["id"], item["id"], {"purchased": True})
    _patch(client, lst["id"], item["id"], {"name": "Medias negras"})

    response = client.post(
        f"/lists/{lst['id']}/purchases/close",
        json={
            "store": "Mercadona",
            "lines": [
                {"item_id": item["id"], "name": "Medias de malla", "undo_pack_from_name": True}
            ],
        },
    )

    assert response.status_code == 409
    row = session.get_one(ListItem, item["id"])
    session.refresh(row)
    assert row.name == "Medias negras"
    assert row.pack == MALLA
    purchase = session.get_one(Purchase, row.purchase_id)
    session.refresh(purchase)
    assert purchase.closed_at is None


def test_a_close_that_renames_forgets_the_typed_name(client: TestClient, session: Session):
    lst = _list(client)
    item = _item(client, lst["id"], "Medias de malla")
    _patch(client, lst["id"], item["id"], {"purchased": True})

    client.post(
        f"/lists/{lst['id']}/purchases/close",
        json={"store": "Mercadona", "lines": [{"item_id": item["id"], "name": "Calcetines"}]},
    )

    row = session.get_one(ListItem, item["id"])
    session.refresh(row)
    assert row.name_as_entered is None


def test_undoing_keeps_a_typed_size_and_gives_back_only_the_container(client: TestClient):
    lst = _list(client)
    item = _item(client, lst["id"], "Leche brik")
    _patch(
        client,
        lst["id"],
        item["id"],
        {
            "pack": {"count": 1, "content": 1, "unit": "l", "container": "brik"},
            "pack_source": "manual",
        },
    )

    body = _undo(client, lst["id"], item["id"]).json()

    assert body["name"] == "Leche brik"
    assert body["pack"] == {"count": 1, "content": 1, "unit": "l", "container": None}
    assert body["pack_source"] == "manual"
    assert body["pack_container_source"] is None


def test_a_weighed_line_that_takes_the_word_back_forgets_the_typed_name(
    client: TestClient, session: Session
):
    lst = _list(client)
    item = _item(client, lst["id"], "Patatas de malla")
    row = session.get_one(ListItem, item["id"])
    session.refresh(row)
    row.price_per = "KILOGRAM"

    drop_format_when_weighed(row)

    assert row.pack is None
    assert row.name == "Patatas malla"
    assert row.name_as_entered is None
