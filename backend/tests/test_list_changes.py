from datetime import UTC, datetime, timedelta

import pytest
import sqlalchemy as sa
from fastapi.testclient import TestClient
from sqlmodel import Session, col, func, select

from app.db import change_log
from app.db.change_log import LoggedSession, restart_change_logs
from app.db.models import (
    BarcodeCache,
    Category,
    List,
    ListChange,
    ListInvite,
    ListItem,
    ListMember,
    Purchase,
    ReceiptScan,
    User,
    UserFeature,
)
from app.services.list_sync import read_changes
from app.services.product_category import (
    FLAG,
    classify_with_ai,
    fill_from_openfoodfacts,
    run_deadline,
)
from tests.list_mirror import ListMirror

MILKS = "en:milks"
EAN = "8480000123459"


@pytest.fixture
def list_id(client: TestClient, session: Session) -> str:
    session.add(Category(id=MILKS, name_es="Leches", taxonomy="food"))
    session.commit()
    return client.post("/lists", json={"name": "Casa"}).json()["id"]


@pytest.fixture
def mirror(client: TestClient, list_id: str) -> ListMirror:
    mirror = ListMirror(client, list_id)
    assert mirror.sync()["full"]
    return mirror


def _add(client: TestClient, list_id: str, name: str, **fields) -> dict:
    answer = client.post(f"/lists/{list_id}/items", json={"name": name, **fields})
    return answer.raise_for_status().json()


def _patch(client: TestClient, item: dict, **fields) -> dict:
    answer = client.patch(f"/lists/{item['list_id']}/items/{item['id']}", json=fields)
    return answer.raise_for_status().json()


def _close(client: TestClient, list_id: str, *items: dict, **fields) -> dict:
    body = {"store": "Dia", "lines": [{"item_id": item["id"]} for item in items], **fields}
    return client.post(f"/lists/{list_id}/purchases/close", json=body).raise_for_status().json()


def _changed(answer: dict) -> set[str]:
    return {row["name"] for row in answer["items"]}


def test_a_client_with_nothing_new_gets_no_rows_and_keeps_its_cursor(client, list_id, mirror):
    _add(client, list_id, "Leche")
    cursor = mirror.sync()["cursor"]

    answer = mirror.assert_in_step()

    assert answer["cursor"] == cursor
    assert answer["header"] is None
    assert not any(answer[kind] for kind in ("items", "purchases", "stores", "members"))


def test_an_added_line_travels_alone_with_its_new_store(client, list_id, mirror):
    bread = _add(client, list_id, "Pan", stores=["Dia"])
    _patch(client, bread, purchased=True)
    mirror.sync()
    _add(client, list_id, "Leche", stores=["Mercadona"])

    answer = mirror.assert_in_step()

    assert _changed(answer) == {"Leche"}
    assert answer["purchases"] == answer["members"] == []
    assert [store["display_name"] for store in answer["stores"]] == ["Mercadona"]


def test_a_line_changed_twice_comes_once(client, list_id, mirror):
    item = _add(client, list_id, "Leche")
    _patch(client, item, quantity="2")

    assert len(mirror.assert_in_step()["items"]) == 1


def test_a_deleted_line_is_named(client, list_id, mirror):
    item = _add(client, list_id, "Leche")
    mirror.sync()
    client.delete(f"/lists/{list_id}/items/{item['id']}").raise_for_status()

    assert mirror.assert_in_step()["deleted"]["items"] == [item["id"]]


def test_buying_and_undoing_brings_the_trip_and_takes_it_away(client, list_id, mirror):
    item = _add(client, list_id, "Leche")
    bought = _patch(client, item, purchased=True)
    assert [trip["id"] for trip in mirror.assert_in_step()["purchases"]] == [bought["purchase_id"]]

    _patch(client, item, purchased=False)
    assert mirror.assert_in_step()["deleted"]["purchases"] == [bought["purchase_id"]]


def test_closing_a_whole_cart_moves_the_boundary_of_its_lines(client, list_id, mirror):
    item = _add(client, list_id, "Leche")
    _patch(client, item, purchased=True)
    mirror.sync()

    _close(client, list_id, item)

    answer = mirror.assert_in_step()
    assert _changed(answer) == {"Leche"}
    assert answer["purchases"][0]["store"] == "Dia"


def test_closing_part_of_a_cart_splits_it(client, list_id, mirror):
    milk, bread = _add(client, list_id, "Leche"), _add(client, list_id, "Pan")
    _patch(client, milk, purchased=True)
    _patch(client, bread, purchased=True)
    mirror.sync()

    _close(client, list_id, milk)

    assert len(mirror.assert_in_step()["purchases"]) == 2


def test_correcting_a_purchase_reaches_its_lines(client, list_id, mirror):
    item = _add(client, list_id, "Leche")
    _patch(client, item, purchased=True)
    trip = _close(client, list_id, item)
    mirror.sync()

    client.patch(
        f"/lists/{list_id}/purchases/{trip['id']}", json={"store": "Lidl"}
    ).raise_for_status()

    answer = mirror.assert_in_step()
    assert [row["purchase_store"] for row in answer["items"]] == ["Lidl"]


def test_deleting_a_purchase_names_it_and_its_lines(client, session, user, list_id, mirror):
    item = _add(client, list_id, "Leche")
    _patch(client, item, purchased=True)
    trip = _close(client, list_id, item)
    session.add(ReceiptScan(list_id=list_id, scanned_by=user.id, purchase_id=trip["id"]))
    session.commit()
    mirror.sync()
    session.execute(sa.text("UPDATE purchases SET closed_at = tears_off_at"))
    session.commit()

    client.delete(f"/lists/{list_id}/purchases/{trip['id']}").raise_for_status()

    deleted = mirror.assert_in_step()["deleted"]
    assert (deleted["items"], deleted["purchases"]) == ([item["id"]], [trip["id"]])


def test_a_receipt_linked_later_reaches_the_purchase_and_its_lines(
    client, session, user, list_id, mirror
):
    item = _add(client, list_id, "Leche")
    _patch(client, item, purchased=True)
    trip = _close(client, list_id, item)
    scan = ReceiptScan(list_id=list_id, scanned_by=user.id)
    session.add(scan)
    session.commit()
    mirror.sync()

    scan.purchase_id = trip["id"]
    session.add(scan)
    session.commit()
    answer = mirror.assert_in_step()
    assert answer["items"][0]["purchase_has_receipt"]
    assert answer["purchases"][0]["has_receipt"]

    scan.file_path, scan.file_content_type = "receipts/a.jpg", "image/jpeg"
    session.add(scan)
    session.commit()
    assert mirror.assert_in_step()["purchases"][0]["receipt"]["scan_id"] == scan.id


def test_buying_by_weight_marks_the_other_lines_of_the_product(client, list_id, mirror):
    _add(client, list_id, "Pollo")
    _add(client, list_id, "Pan")
    other = _add(client, list_id, "Pavo")
    mirror.sync()

    weighed = _patch(client, other, name="pollo", price=5, price_per="KILOGRAM")
    assert _changed(mirror.assert_in_step()) == {"Pollo", "pollo"}

    _patch(client, weighed, name="Pavo")
    assert _changed(mirror.assert_in_step()) == {"Pollo", "Pavo"}


def test_a_weighed_code_marks_the_lines_that_carry_it(client, list_id, mirror):
    whole = _add(client, list_id, "Pollo entero", ean=EAN)
    _patch(client, whole, purchased=True)
    mirror.sync()

    weighed = _add(client, list_id, "Pechuga", ean=EAN, price=5, price_per="KILOGRAM")
    assert _changed(mirror.assert_in_step()) == {"Pollo entero", "Pechuga"}

    client.delete(f"/lists/{list_id}/items/{weighed['id']}").raise_for_status()
    assert _changed(mirror.assert_in_step()) == {"Pollo entero"}


def test_a_typed_category_reaches_every_line_of_the_product(client, list_id, mirror):
    first = _add(client, list_id, "Leche", brand="Puleva")
    _patch(client, first, purchased=True)
    second = _add(client, list_id, "leche", brand="puleva")
    _patch(client, second, purchased=True)
    _add(client, list_id, "Leche", brand="Pascual")
    mirror.sync()

    _patch(client, first, category=MILKS)

    answer = mirror.assert_in_step()
    assert {row["brand"] for row in answer["items"]} == {"Puleva", "puleva"}


def test_the_nightly_categories_are_logged(client, session, list_id, mirror):
    _add(client, list_id, "Leche", ean=EAN)
    session.add(BarcodeCache(ean=EAN, name="Leche", categories_tags=[MILKS]))
    session.commit()
    mirror.sync()

    assert fill_from_openfoodfacts(session).placed == 1

    assert mirror.assert_in_step()["items"][0]["category"]["id"] == MILKS


def test_a_renamed_list_and_store_are_logged(client, list_id, mirror):
    _add(client, list_id, "Leche", stores=["Dia"])
    mirror.sync()
    client.patch(f"/lists/{list_id}", json={"name": "Playa", "emoji": "🏖"}).raise_for_status()
    client.patch(f"/lists/{list_id}/stores/dia", json={"display_name": "DIA"}).raise_for_status()

    answer = mirror.assert_in_step()

    assert (answer["header"]["name"], answer["header"]["emoji"]) == ("Playa", "🏖")
    assert [store["display_name"] for store in answer["stores"]] == ["DIA"]


def test_another_lists_changes_stay_out(client, list_id, mirror):
    other = client.post("/lists", json={"name": "Otra"}).json()["id"]
    for name in ("Pan", "Queso", "Huevos"):
        _add(client, other, name, stores=["Lidl"])
    _add(client, list_id, "Leche")

    answer = mirror.assert_in_step()

    assert _changed(answer) == {"Leche"}
    assert not any(answer["deleted"].values())


def test_members_come_and_go(client, session, other_user: User, list_id, mirror):
    other_user.photo_url = "https://example.com/bob.jpg"
    session.add_all([other_user, ListMember(list_id=list_id, user_id=other_user.id)])
    session.commit()
    [joined] = mirror.assert_in_step()["members"]
    assert joined["user_id"] == other_user.id
    assert (joined["display_name"], joined["photo_url"]) == ("Bob", other_user.photo_url)

    client.delete(f"/lists/{list_id}/members/{other_user.id}").raise_for_status()
    assert mirror.assert_in_step()["deleted"]["members"] == [other_user.id]


def test_personal_marks_are_not_changes_of_the_list(client, session, list_id, mirror):
    before = session.get_one(List, list_id).revision

    client.post(f"/lists/{list_id}/seen").raise_for_status()
    client.put(f"/lists/{list_id}/archive").raise_for_status()

    session.expire_all()
    assert session.get_one(List, list_id).revision == before


def test_a_cursor_the_server_does_not_know_gets_the_whole_list(client, list_id, mirror):
    _add(client, list_id, "Leche")
    other = client.post("/lists", json={"name": "Otra"}).json()["id"]
    foreign = client.get(f"/lists/{other}/changes").json()["cursor"]

    for since in ("unknown", foreign):
        answer = client.get(f"/lists/{list_id}/changes", params={"since": since}).json()
        assert answer["full"]
        assert _changed(answer) == {"Leche"}


def test_only_the_last_revisions_are_kept(client, session, list_id, mirror, monkeypatch):
    monkeypatch.setattr(change_log, "KEPT_REVISIONS", 2)
    item = _add(client, list_id, "Leche")
    for quantity in ("2", "3", "4"):
        _patch(client, item, quantity=quantity)

    kept = session.exec(
        select(ListChange.revision).where(ListChange.list_id == list_id).distinct()
    ).all()
    latest = session.exec(select(List.revision).where(List.id == list_id)).one()
    assert set(kept) == {latest - 1, latest}
    assert mirror.sync()["full"]


def test_a_list_with_no_log_is_read_whole_with_no_cursor(client, session, list_id):
    session.exec(sa.delete(ListChange))
    session.commit()

    answer = client.get(f"/lists/{list_id}/changes").json()

    assert answer["full"]
    assert answer["cursor"] is None


def test_restarting_the_logs_sends_every_client_back_to_a_full_read(
    client, session, list_id, mirror
):
    _add(client, list_id, "Leche")
    mirror.sync()

    restart_change_logs(session)
    session.commit()

    assert mirror.sync()["full"]
    mirror.assert_in_step()


def test_a_rolled_back_write_leaves_no_trace(session, user, list_id):
    before = session.exec(select(func.count(col(ListChange.id)))).one()
    session.add(ListItem(list_id=list_id, name="Leche", added_by=user.id))
    session.flush()
    session.rollback()
    session.commit()

    assert session.exec(select(func.count(col(ListChange.id)))).one() == before


def test_a_savepoint_that_fails_keeps_the_changes_around_it(session, user, list_id, mirror):
    session.add(ListItem(list_id=list_id, name="Leche", added_by=user.id))
    session.flush()
    savepoint = session.begin_nested()
    now = datetime.now(UTC)
    session.add(Purchase(list_id=list_id, tears_off_at=now + timedelta(days=1)))
    session.flush()
    savepoint.rollback()
    session.commit()

    answer = mirror.assert_in_step()
    assert _changed(answer) == {"Leche"}
    assert answer["purchases"] == []


def test_a_bulk_write_that_skips_the_log_is_refused(session: Session, list_id):
    with pytest.raises(RuntimeError, match="ListItem"):
        session.exec(sa.update(ListItem).values(quantity="2"))
    with pytest.raises(RuntimeError, match="ListMember"):
        session.exec(sa.delete(ListMember))


def test_the_app_opens_logged_sessions(monkeypatch, engine):
    from app.db import session as db_session

    monkeypatch.setattr(db_session, "get_engine", lambda: engine)
    assert isinstance(next(db_session.get_session()), LoggedSession)


def test_deleting_a_list_deletes_its_log(client, session, foreign_keys_enforced, list_id, mirror):
    _add(client, list_id, "Leche")

    client.delete(f"/lists/{list_id}").raise_for_status()

    assert session.exec(select(ListChange).where(ListChange.list_id == list_id)).all() == []


def test_an_outsider_cannot_read_the_changes(other_client, list_id):
    assert other_client.get(f"/lists/{list_id}/changes").status_code == 403


def test_a_manual_purchase_is_logged(client, list_id, mirror):
    body = {"store": "Dia", "date": "2026-01-05", "total": 12.5}
    client.post(f"/lists/{list_id}/purchases/manual", json=body).raise_for_status()

    assert [trip["total"] for trip in mirror.assert_in_step()["purchases"]] == [12.5]


def test_buying_a_line_again_is_logged(client, session, list_id, mirror):
    item = _add(client, list_id, "Leche")
    _patch(client, item, purchased=True)
    trip = _close(client, list_id, item)
    mirror.sync()

    client.post(
        f"/lists/{list_id}/purchases/{trip['id']}/items/{item['id']}/rebuy"
    ).raise_for_status()

    assert [row["purchased"] for row in mirror.assert_in_step()["items"]] == [False]


def test_a_receipt_apply_is_logged(client, session, user, list_id, mirror):
    user.receipt_consent = "granted"
    session.add(user)
    session.add(
        UserFeature(
            user_id=user.id, feature="ai_receipt_scanning", enabled=True, granted_by="admin"
        )
    )
    scan = ReceiptScan(list_id=list_id, scanned_by=user.id, file_path="receipts/a.jpg")
    session.add(scan)
    session.commit()
    item = _add(client, list_id, "Leche")
    mirror.sync()

    body = {
        "scan_id": scan.id,
        "store": "Dia",
        "receipt_total": 3.5,
        "patches": [{"item_id": item["id"], "price": 1.5, "store": "Dia"}],
        "new_items": [{"name": "Pan", "price": 2, "store": "Dia"}],
        "mappings": [],
    }
    client.post(f"/lists/{list_id}/receipt-prices", json=body).raise_for_status()

    answer = mirror.assert_in_step()
    assert _changed(answer) == {"Leche", "Pan"}
    assert answer["purchases"][0]["receipt"]["scan_id"] == scan.id


def test_an_accepted_invite_and_a_transfer_are_logged(
    client, other_client, session, user, other_user, list_id, mirror
):
    invite = ListInvite(list_id=list_id, invited_email=other_user.email, invited_by=user.id)
    session.add(invite)
    session.commit()
    other_client.post(f"/invites/{invite.id}/accept").raise_for_status()
    assert [row["user_id"] for row in mirror.assert_in_step()["members"]] == [other_user.id]

    client.put(f"/lists/{list_id}/owner", json={"user_id": other_user.id}).raise_for_status()
    assert mirror.assert_in_step()["header"]["owner_id"] == other_user.id


def test_the_categories_the_ai_guesses_are_logged(client, session, user, list_id, mirror):
    class Milks:
        def classify(self, products, vocabulary):
            return [MILKS] * len(products)

    user.classify_consent = "granted"
    session.add(user)
    session.add(UserFeature(user_id=user.id, feature=FLAG, enabled=True, granted_by="admin"))
    session.commit()
    _add(client, list_id, "Leche")
    mirror.sync()

    assert classify_with_ai(session, Milks(), deadline=run_deadline()) == 1

    assert mirror.assert_in_step()["items"][0]["category_source"] == "ai"


def test_the_header_is_as_new_as_the_cursor(session, engine, list_id):
    lst = session.get_one(List, list_id)
    assert lst.name == "Casa"
    with LoggedSession(engine) as other:
        other.get_one(List, list_id).name = "Playa"
        other.commit()

    answer = read_changes(session, lst, None)

    assert answer.header is not None
    assert answer.header.name == "Playa"


def test_a_line_the_session_read_before_another_write_is_not_missed(
    session, engine, user, list_id, mirror
):
    held = ListItem(list_id=list_id, name="Pavo", added_by=user.id)
    other = ListItem(list_id=list_id, name="Pollo", added_by=user.id)
    session.add_all([held, other])
    session.commit()
    assert (held.name, other.name) == ("Pavo", "Pollo")
    with LoggedSession(engine) as member:
        member.get_one(ListItem, held.id).name = "Pollo"
        member.commit()
    mirror.sync()

    other.price, other.price_per = 5, "KILOGRAM"
    session.add(other)
    session.commit()

    assert {row["id"] for row in mirror.assert_in_step()["items"]} == {held.id, other.id}
