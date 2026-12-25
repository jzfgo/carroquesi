from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlmodel import Session

from app.db.models import BarcodeCache, ListItem
from app.db.models import List as ShoppingList
from app.schemas.items import PackFormat
from app.services.pack_from_name import drop_format_when_weighed, fill_from_receipt, has_size

EAN = "8410188011128"
BRIK = {"count": 1, "content": None, "unit": None, "container": "brik"}
ONE_LITRE = {"count": 1, "content": 1, "unit": "l", "container": None}
BRIK_LITRE = {"count": 1, "content": 1, "unit": "l", "container": "brik"}


def _list(client: TestClient) -> dict:
    return client.post("/lists", json={"name": "Compra"}).json()


def _item(client: TestClient, list_id: str, **body) -> dict:
    return client.post(f"/lists/{list_id}/items", json={"name": "Leche", **body}).json()


def _patch(client: TestClient, list_id: str, item_id: str, body: dict):
    return client.patch(f"/lists/{list_id}/items/{item_id}", json=body)


def test_a_container_alone_is_a_format():
    assert PackFormat(container="brik").model_dump() == BRIK


def test_a_container_is_stored_trimmed_and_lowercase():
    assert PackFormat(container="  Botella  Grande ").container == "botella grande"


def test_a_blank_container_is_no_container():
    with pytest.raises(ValidationError):
        PackFormat(container="   ")


def test_a_container_longer_than_40_characters_is_refused():
    with pytest.raises(ValidationError):
        PackFormat(container="b" * 41)


def test_a_typed_container_alone_is_kept(client: TestClient, session: Session):
    lst = _list(client)

    item = _item(client, lst["id"], pack={"container": "Garrafa"})

    assert item["pack"] == {**BRIK, "container": "garrafa"}
    assert session.get_one(ListItem, item["id"]).pack_source == "manual"


def test_a_container_in_the_name_moves_to_the_format(client: TestClient, session: Session):
    lst = _list(client)

    item = _item(client, lst["id"], name="Leche entera Brik")

    assert item["name"] == "Leche entera"
    assert item["pack"] == BRIK
    assert session.get_one(ListItem, item["id"]).pack_source == "name"


def test_changing_only_the_container_clears_the_ean(client: TestClient):
    lst = _list(client)
    item = _item(client, lst["id"], ean=EAN, pack=BRIK_LITRE)

    patched = _patch(
        client, lst["id"], item["id"], {"pack": {**BRIK_LITRE, "container": "botella"}}
    )

    assert patched.json()["ean"] is None
    assert patched.json()["pack"]["container"] == "botella"


def _line(session: Session, list_id: str, **columns) -> ListItem:
    owner = session.get_one(ShoppingList, list_id).owner_id
    line = ListItem(list_id=list_id, added_by=owner, name="Leche", **columns)
    session.add(line)
    session.commit()
    return line


@pytest.mark.parametrize("source", ["manual", "name"])
def test_a_receipt_size_fills_a_container_alone_and_keeps_it(
    client: TestClient, session: Session, source: str
):
    lst = _list(client)
    line = _line(
        session,
        lst["id"],
        pack_container="brik",
        pack_source=source,
        pack_container_source=source,
    )

    fill_from_receipt(line, ONE_LITRE)

    assert line.pack == BRIK_LITRE
    assert line.pack_source == "receipt"
    assert line.pack_container_source == source


def test_a_typed_container_survives_a_rename_with_a_size(client: TestClient, session: Session):
    lst = _list(client)
    line = _line(
        session,
        lst["id"],
        pack_container="brik",
        pack_source="manual",
        pack_container_source="manual",
    )
    fill_from_receipt(line, ONE_LITRE)
    session.add(line)
    session.commit()

    renamed = _patch(client, lst["id"], line.id, {"name": "Leche 6x1L"}).json()

    assert renamed["name"] == "Leche"
    assert renamed["pack"] == {"count": 6, "content": 1, "unit": "l", "container": "brik"}
    assert renamed["pack_source"] == "name"
    assert renamed["pack_container_source"] == "manual"


def test_a_rename_with_a_size_keeps_the_container_from_the_name(client: TestClient):
    lst = _list(client)
    item = _item(client, lst["id"], name="Leche Brik")

    renamed = _patch(client, lst["id"], item["id"], {"name": "Leche 1L"}).json()

    assert renamed["name"] == "Leche"
    assert renamed["pack"] == BRIK_LITRE


def test_a_receipt_container_fills_a_line_with_no_container(client: TestClient, session: Session):
    lst = _list(client)
    line = _line(session, lst["id"])

    fill_from_receipt(line, BRIK_LITRE)

    assert line.pack == BRIK_LITRE


def test_a_receipt_container_alone_fills_a_line_with_no_format(
    client: TestClient, session: Session
):
    lst = _list(client)
    line = _line(session, lst["id"])

    fill_from_receipt(line, BRIK)

    assert line.pack == BRIK
    assert line.pack_source == "receipt"


def test_a_pack_of_two_has_a_size():
    assert has_size({"count": 2, "content": None, "unit": None, "container": None})
    assert not has_size({"count": 1, "content": None, "unit": None, "container": "brik"})


def test_a_receipt_never_replaces_a_size(client: TestClient, session: Session):
    lst = _list(client)
    line = _line(session, lst["id"], pack_content=2, pack_content_unit="l", pack_source="manual")

    fill_from_receipt(line, BRIK_LITRE)

    assert line.pack == {"count": 1, "content": 2, "unit": "l", "container": None}
    assert line.pack_source == "manual"


def test_a_receipt_container_alone_never_replaces_another(client: TestClient, session: Session):
    lst = _list(client)
    line = _line(session, lst["id"], pack_container="botella", pack_source="manual")

    fill_from_receipt(line, BRIK)

    assert line.pack == {**BRIK, "container": "botella"}


def test_open_food_facts_fills_the_size_of_a_container_alone(client: TestClient, session: Session):
    session.add(BarcodeCache(ean=EAN, name="Leche", quantity="1 l"))
    session.commit()
    lst = _list(client)

    item = _item(client, lst["id"], ean=EAN, pack={"container": "brik"})

    assert item["pack"] == BRIK_LITRE


def test_a_scanned_ean_fills_the_size_from_the_lists_own_line(client: TestClient, session: Session):
    lst = _list(client)
    stamp = datetime.now(UTC) - timedelta(hours=1)
    _line(
        session,
        lst["id"],
        ean=EAN,
        pack_content=1,
        pack_content_unit="l",
        pack_container="botella",
        purchased_at=stamp,
        updated_at=stamp,
    )
    item = _item(client, lst["id"], name="Leche entera", pack={"container": "brik"})

    patched = _patch(client, lst["id"], item["id"], {"ean": EAN})

    assert patched.json()["pack"] == BRIK_LITRE


@pytest.mark.parametrize(
    ("size", "expected"),
    [
        ({"pack_content": 1, "pack_content_unit": "l"}, ONE_LITRE),
        ({"pack_count": 2}, {"count": 2, "content": None, "unit": None, "container": None}),
    ],
)
def test_the_ean_prefers_a_line_with_a_size_over_a_newer_container_alone(
    client: TestClient, session: Session, size: dict, expected: dict
):
    lst = _list(client)
    older = datetime.now(UTC) - timedelta(hours=2)
    newer = datetime.now(UTC) - timedelta(hours=1)
    _line(session, lst["id"], ean=EAN, purchased_at=older, updated_at=older, **size)
    _line(session, lst["id"], ean=EAN, pack_container="brik", purchased_at=newer, updated_at=newer)

    item = _item(client, lst["id"], name="Leche entera", ean=EAN)

    assert item["pack"] == expected


def test_a_weighed_line_puts_the_container_from_its_name_back(client: TestClient):
    lst = _list(client)

    item = _item(
        client, lst["id"], name="Ternera bandeja", price=8.82, price_per="KILOGRAM", quantity="1 kg"
    )

    assert item["name"] == "Ternera bandeja"
    assert item["pack"] is None


def _typed_brik_with_a_guessed_litre(client: TestClient, session: Session) -> tuple[str, str]:
    lst = _list(client)
    item = _item(client, lst["id"], pack=BRIK)
    session.add(BarcodeCache(ean=EAN, name="Leche", quantity="1 l"))
    session.commit()
    filled = _patch(client, lst["id"], item["id"], {"ean": EAN}).json()
    assert filled["pack"] == BRIK_LITRE
    assert (filled["pack_source"], filled["pack_container_source"]) == ("openfoodfacts", "manual")
    return lst["id"], item["id"]


def test_a_new_code_keeps_a_typed_container(client: TestClient, session: Session):
    list_id, item_id = _typed_brik_with_a_guessed_litre(client, session)
    session.add(BarcodeCache(ean="8480000123456", name="Leche", quantity="6 x 1 l"))
    session.commit()

    changed = _patch(client, list_id, item_id, {"ean": "8480000123456"}).json()

    assert changed["pack"] == {"count": 6, "content": 1, "unit": "l", "container": "brik"}
    assert changed["pack_container_source"] == "manual"


@pytest.mark.parametrize(
    ("source", "kept", "kept_source"), [("manual", BRIK, "manual"), ("openfoodfacts", None, None)]
)
def test_a_weighed_line_keeps_only_a_typed_container(
    client: TestClient,
    session: Session,
    source: str,
    kept: dict | None,
    kept_source: str | None,
):
    lst = _list(client)
    line = _line(
        session,
        lst["id"],
        pack_content=1,
        pack_content_unit="l",
        pack_container="brik",
        pack_source="openfoodfacts",
        pack_container_source=source,
        price_per="KILOGRAM",
    )

    drop_format_when_weighed(line)

    assert line.pack == kept
    assert (line.pack_source, line.pack_container_source) == (kept_source, kept_source)
    assert line.name == "Leche"


def test_a_scan_fill_keeps_the_typed_container_source(client: TestClient):
    lst = _list(client)
    item = _item(client, lst["id"], pack=BRIK)

    filled = _patch(
        client, lst["id"], item["id"], {"pack": BRIK_LITRE, "pack_source": "openfoodfacts"}
    )

    assert (filled.json()["pack_source"], filled.json()["pack_container_source"]) == (
        "openfoodfacts",
        "manual",
    )


def test_a_scan_fill_with_another_container_takes_the_scan_source(client: TestClient):
    lst = _list(client)
    item = _item(client, lst["id"], pack=BRIK)
    bottle = {**BRIK_LITRE, "container": "botella"}

    filled = _patch(
        client, lst["id"], item["id"], {"pack": bottle, "pack_source": "openfoodfacts"}
    ).json()

    assert (filled["pack_source"], filled["pack_container_source"]) == (
        "openfoodfacts",
        "openfoodfacts",
    )


def test_a_size_typed_by_hand_keeps_where_the_container_came_from(client: TestClient):
    lst = _list(client)
    item = _item(client, lst["id"], name="Leche Brik")

    typed = _patch(client, lst["id"], item["id"], {"pack": BRIK_LITRE}).json()

    assert (typed["pack_source"], typed["pack_container_source"]) == ("manual", "name")


def test_a_new_code_keeps_a_container_from_the_name(client: TestClient, session: Session):
    lst = _list(client)
    item = _item(client, lst["id"], name="Leche Brik")
    session.add(BarcodeCache(ean=EAN, name="Leche", quantity="1 l"))
    session.add(BarcodeCache(ean="8480000123456", name="Leche", quantity="6 x 1 l"))
    session.commit()
    _patch(client, lst["id"], item["id"], {"ean": EAN})

    changed = _patch(client, lst["id"], item["id"], {"ean": "8480000123456"}).json()

    assert changed["pack"] == {"count": 6, "content": 1, "unit": "l", "container": "brik"}
    assert changed["pack_container_source"] == "name"


def test_a_code_with_no_size_gives_back_the_old_one(client: TestClient, session: Session):
    list_id, item_id = _typed_brik_with_a_guessed_litre(client, session)

    changed = _patch(client, list_id, item_id, {"ean": "8480000999999"}).json()

    assert changed["pack"] == BRIK_LITRE
    assert (changed["pack_source"], changed["pack_container_source"]) == ("openfoodfacts", "manual")


def test_a_weighed_line_gives_a_name_container_back_under_a_guessed_size(
    client: TestClient, session: Session
):
    lst = _list(client)
    line = _line(
        session,
        lst["id"],
        pack_content=500,
        pack_content_unit="g",
        pack_container="tarro",
        pack_source="openfoodfacts",
        pack_container_source="name",
        price_per="KILOGRAM",
    )

    drop_format_when_weighed(line)

    assert line.name == "Leche tarro"
    assert line.pack is None


def test_a_name_with_another_container_leaves_a_typed_one_alone(
    client: TestClient, session: Session
):
    lst = _list(client)
    line = _line(
        session,
        lst["id"],
        pack_content=1,
        pack_content_unit="l",
        pack_container="garrafa",
        pack_source="openfoodfacts",
        pack_container_source="manual",
    )

    renamed = _patch(client, lst["id"], line.id, {"name": "Agua 6x1,5L lata"}).json()

    assert renamed["name"] == "Agua 6x1,5L lata"
    assert renamed["pack"] == {"count": 1, "content": 1, "unit": "l", "container": "garrafa"}


def test_removing_the_container_leaves_no_container_source(client: TestClient):
    lst = _list(client)
    item = _item(client, lst["id"], name="Leche entera Brik")

    cleared = _patch(
        client, lst["id"], item["id"], {"pack": ONE_LITRE, "pack_source": "manual"}
    ).json()
    again = _patch(client, lst["id"], item["id"], {"pack": {**ONE_LITRE, "count": 2}}).json()

    assert cleared["pack_container_source"] is None
    assert again["pack_container_source"] is None
