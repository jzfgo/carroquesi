from fastapi.testclient import TestClient

MUSA = "8410000000017"
AGUA_BIG = "8400000000018"
AGUA_SMALL = "8400000000025"


def _create_list(client):
    return client.post("/lists", json={"name": "Casa"}).json()


def _add(client, list_id: str, name: str, **fields) -> dict:
    return client.post(f"/lists/{list_id}/items", json={"name": name, **fields}).json()


def _bought(client, list_id: str, name: str, **fields) -> dict:
    item = _add(client, list_id, name, **fields)
    return client.patch(f"/lists/{list_id}/items/{item['id']}", json={"purchased": True}).json()


def test_a_new_line_takes_the_only_ean_of_its_product(client: TestClient):
    lst = _create_list(client)
    _bought(
        client, lst["id"], "Mayonesa", brand="Musa", ean=MUSA, pack={"content": 450, "unit": "ml"}
    )

    line = _add(client, lst["id"], "mayonésa", brand="MUSA")

    assert line["ean"] == MUSA
    assert line["pack"] == {"count": 1, "content": 450.0, "unit": "ml", "container": None}


def test_the_brand_is_part_of_the_product(client: TestClient):
    lst = _create_list(client)
    _bought(client, lst["id"], "Mayonesa", brand="Musa", ean=MUSA)

    assert _add(client, lst["id"], "Mayonesa")["ean"] is None


def test_two_eans_and_no_format_inherit_nothing(client: TestClient):
    lst = _create_list(client)
    _bought(client, lst["id"], "Agua 1,5L", ean=AGUA_BIG)
    _bought(client, lst["id"], "Agua 50cl", ean=AGUA_SMALL)

    assert _add(client, lst["id"], "Agua")["ean"] is None


def test_the_format_picks_one_of_several_eans(client: TestClient):
    lst = _create_list(client)
    _bought(client, lst["id"], "Agua 1,5L", ean=AGUA_BIG)
    _bought(client, lst["id"], "Agua 50cl", ean=AGUA_SMALL)

    assert _add(client, lst["id"], "Agua 50cl")["ean"] == AGUA_SMALL


def test_a_format_the_only_ean_contradicts_inherits_nothing(client: TestClient):
    lst = _create_list(client)
    _bought(client, lst["id"], "Agua 1,5L", ean=AGUA_BIG)

    line = _add(client, lst["id"], "Agua 1L")

    assert line["ean"] is None
    assert line["pack"]["content"] == 1.0


def test_a_weighed_line_inherits_nothing(client: TestClient):
    lst = _create_list(client)
    _bought(client, lst["id"], "Queso", ean=MUSA)

    assert _add(client, lst["id"], "Queso", price=9.9, price_per="KILOGRAM")["ean"] is None


def test_another_list_lends_no_ean(client: TestClient, second_list):
    lst = _create_list(client)
    _bought(client, second_list["id"], "Mayonesa", ean=MUSA)

    assert _add(client, lst["id"], "Mayonesa")["ean"] is None


def test_a_rename_inherits_nothing(client: TestClient):
    lst = _create_list(client)
    _bought(client, lst["id"], "Mayonesa", ean=MUSA)
    line = _add(client, lst["id"], "Mahonesa")

    renamed = client.patch(f"/lists/{lst['id']}/items/{line['id']}", json={"name": "Mayonesa"})

    assert renamed.json()["ean"] is None


def test_a_line_new_on_the_close_inherits_the_ean(client: TestClient):
    lst = _create_list(client)
    _bought(client, lst["id"], "Mayonesa", ean=MUSA)
    milk = _bought(client, lst["id"], "Leche")

    client.post(
        f"/lists/{lst['id']}/purchases/close",
        json={
            "store": "Lidl",
            "lines": [{"item_id": milk["id"]}],
            "new_items": [{"name": "Mayonesa"}],
        },
    )

    items = client.get(f"/lists/{lst['id']}/items").json()
    born = [i for i in items if i["name"] == "Mayonesa" and i["ean"] == MUSA]
    assert len(born) == 2


def test_another_brand_does_not_hide_the_products_ean(client: TestClient):
    lst = _create_list(client)
    _bought(client, lst["id"], "Mayonesa", brand="Musa", ean=MUSA)
    _bought(client, lst["id"], "Mayonesa", ean=AGUA_BIG)

    assert _add(client, lst["id"], "Mayonesa")["ean"] == AGUA_BIG


def test_two_eans_seen_with_the_size_inherit_nothing(client: TestClient):
    lst = _create_list(client)
    _bought(client, lst["id"], "Agua 50cl", ean=AGUA_BIG)
    _bought(client, lst["id"], "Agua 50cl", ean=AGUA_SMALL)

    assert _add(client, lst["id"], "Agua 50cl")["ean"] is None


def test_a_container_alone_is_no_size_to_pick_by(client: TestClient):
    lst = _create_list(client)
    _bought(client, lst["id"], "Leche 1L", ean=AGUA_BIG)
    _bought(client, lst["id"], "Leche Brik", ean=AGUA_SMALL)

    assert _add(client, lst["id"], "Leche Brik")["ean"] is None
