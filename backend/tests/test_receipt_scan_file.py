from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi import FastAPI
from sqlmodel import select

from app.core.config import get_settings
from app.db.models import List, ListItem, ListMember, Purchase, ReceiptScan, UserFeature
from app.routers import receipt as receipt_router
from app.services import ai, receipt_storage
from app.services.receipt_parser import get_receipt_model
from app.services.receipt_storage import MAX_RECEIPT_BYTES, store_receipt

LIST_ID = "list-scan-file"
URL = f"/lists/{LIST_ID}/receipt-scans"
ANSWER = {
    "store": "Mercadona",
    "receipt_date": "2026-04-11",
    "receipt_time": "17:42",
    "receipt_total": 1.15,
    "lines": [
        {"name": "Pan De Molde", "price_type": "UNIT", "unit_price": 1.15, "line_total": 1.15}
    ],
}


class _Model:
    def __init__(self, session):
        self.session = session
        self.outcome: object = ANSWER
        self.files: list[ai.Attachment | None] = []
        self.in_transaction: bool | None = None

    def ask(self, prompt, schema, attachment=None):
        self.in_transaction = self.session.in_transaction()
        self.files.append(attachment)
        if isinstance(self.outcome, Exception):
            raise self.outcome
        return self.outcome


@pytest.fixture(name="granted", autouse=True)
def granted_fixture(session, user, monkeypatch):
    monkeypatch.setattr(receipt_router, "_today", lambda tz: date(2026, 4, 15))
    user.receipt_consent = "granted"
    session.add_all(
        [
            UserFeature(
                user_id=user.id, feature="ai_receipt_scanning", enabled=True, granted_by="admin"
            ),
            user,
            List(id=LIST_ID, name="Lista", owner_id=user.id),
            ListMember(list_id=LIST_ID, user_id=user.id),
            ListItem(id="item-pan", list_id=LIST_ID, name="Pan de molde", added_by=user.id),
        ]
    )
    session.commit()


def _install(client, model) -> None:
    app = client.app
    assert isinstance(app, FastAPI)
    app.dependency_overrides[get_receipt_model] = lambda: model


@pytest.fixture(name="model")
def model_fixture(client, session):
    model = _Model(session)
    _install(client, model)
    return model


class _Store:
    def __init__(self, session):
        self.session = session
        self.works = True
        self.calls: list[tuple[str, str, str, bytes]] = []
        self.in_transaction: bool | None = None

    def __call__(self, list_id, scan_id, content_type, data):
        self.in_transaction = self.session.in_transaction()
        self.calls.append((list_id, scan_id, content_type, data))
        return f"receipts/{list_id}/{scan_id}" if self.works else None


@pytest.fixture(name="store", autouse=True)
def store_fixture(session, monkeypatch):
    store = _Store(session)
    monkeypatch.setattr(receipt_storage, "store_receipt", store)
    return store


def _post(client, data=b"photo", content_type="image/jpeg", form=None):
    return client.post(
        URL,
        files={"file": ("ticket", data, content_type)},
        data=form or {},
        headers={"X-Client-Timezone": "Asia/Tokyo"},
    )


def _scans(session):
    return session.exec(select(ReceiptScan)).all()


def test_a_photo_is_read_matched_and_recorded(client, session, model):
    response = _post(client)

    assert response.status_code == 200
    body = response.json()
    assert body["store"] == "Mercadona"
    assert body["receipt_date"] == "2026-04-11T08:42:00+00:00"
    assert [line["item_id"] for line in body["matched"]] == ["item-pan"]
    assert model.files == [ai.Attachment(b"photo", "image/jpeg")]
    scan = session.get_one(ReceiptScan, body["scan_id"])
    assert scan.inference_source == "in_cloud"
    assert scan.parsed_lines[0]["name"] == "Pan De Molde"


def test_the_file_that_was_read_is_kept_with_its_scan(client, session, model, store):
    body = _post(client).json()

    assert body["photo_stored"] is True
    assert store.calls == [(LIST_ID, body["scan_id"], "image/jpeg", b"photo")]
    scan = session.get_one(ReceiptScan, body["scan_id"])
    assert scan.file_path == f"receipts/{LIST_ID}/{scan.id}"
    assert scan.file_content_type == "image/jpeg"
    assert scan.file_pages is None


@pytest.mark.parametrize(("content_type", "pages"), [("application/pdf", 3), ("image/jpeg", None)])
def test_only_a_pdf_records_its_pages(client, session, model, content_type, pages):
    body = _post(client, content_type=content_type, form={"pages": "3"}).json()

    assert session.get_one(ReceiptScan, body["scan_id"]).file_pages == pages


def test_a_page_count_below_one_costs_no_read(client, model):
    response = _post(client, content_type="application/pdf", form={"pages": "0"})

    assert response.status_code == 422
    assert model.files == []


def test_a_file_that_cannot_be_kept_does_not_fail_the_scan(
    client, session, model, store, monkeypatch
):
    monkeypatch.setattr(get_settings(), "receipt_storage_bucket", "test-bucket")
    store.works = False

    response = _post(client)

    assert response.status_code == 200
    body = response.json()
    assert body["photo_stored"] is False
    assert body["photo_storage_enabled"] is True
    assert [line["item_id"] for line in body["matched"]] == ["item-pan"]
    scan = session.get_one(ReceiptScan, body["scan_id"])
    assert (scan.file_path, scan.file_content_type, scan.file_pages) == (None, None, None)


@pytest.mark.parametrize(
    ("bucket", "content_type", "enabled"),
    [("test-bucket", "image/heic", True), ("", "image/jpeg", False)],
)
def test_a_heic_or_a_missing_bucket_is_read_but_not_kept(
    client, session, model, monkeypatch, bucket, content_type, enabled
):
    monkeypatch.setattr(receipt_storage, "store_receipt", store_receipt)
    monkeypatch.setattr(get_settings(), "receipt_storage_bucket", bucket)

    response = _post(client, content_type=content_type)

    assert response.status_code == 200
    assert response.json()["photo_stored"] is False
    assert response.json()["photo_storage_enabled"] is enabled
    assert session.get_one(ReceiptScan, response.json()["scan_id"]).file_path is None


def test_the_database_is_released_while_the_file_is_stored(client, model, store):
    _post(client)

    assert store.in_transaction is False


def test_the_database_is_released_while_the_model_reads(client, model):
    _post(client)

    assert model.in_transaction is False


def test_a_scan_can_aim_at_a_purchase(client, session, model):
    opened = datetime.now(UTC) - timedelta(days=5)
    trip = Purchase(
        id="trip-1",
        list_id=LIST_ID,
        opened_at=opened,
        tears_off_at=opened + timedelta(days=1),
        closed_at=opened,
    )
    session.add(trip)
    session.commit()

    response = _post(client, form={"purchase_id": "trip-1"})

    assert response.status_code == 200
    assert response.json()["matched"] == []


def test_a_bad_purchase_costs_no_read(client, session, user, model):
    now = datetime.now(UTC)
    session.add_all(
        [
            List(id="list-other", name="Otra", owner_id=user.id),
            Purchase(id="trip-other", list_id="list-other", opened_at=now, tears_off_at=now),
            Purchase(
                id="trip-open",
                list_id=LIST_ID,
                opened_at=now,
                tears_off_at=now + timedelta(days=1),
            ),
        ]
    )
    session.commit()

    codes = [
        _post(client, form={"purchase_id": id_}).status_code
        for id_ in ("missing", "trip-other", "trip-open")
    ]

    assert codes == [404, 404, 409]
    assert model.files == []


def test_the_viewers_day_finds_the_purchase(client, session, model):
    opened = datetime(2026, 4, 10, 16, tzinfo=UTC)
    session.add(
        Purchase(
            id="trip-tokyo",
            list_id=LIST_ID,
            opened_at=opened,
            tears_off_at=opened + timedelta(hours=23),
            closed_at=opened,
        )
    )
    session.commit()

    assert _post(client).json()["target_purchase"]["id"] == "trip-tokyo"


@pytest.mark.parametrize("failure", [ai.Refused(), ai.TimedOut()])
def test_a_failed_read_says_so_and_stores_nothing(client, session, model, store, failure):
    model.outcome = failure

    response = _post(client)

    assert (response.status_code, response.json()["detail"]) == (502, "receipt_unreadable")
    assert _scans(session) == []
    assert store.calls == []


def test_a_file_at_the_limit_is_read_and_one_byte_more_is_not(client, model):
    assert _post(client, b"x" * MAX_RECEIPT_BYTES).status_code == 200

    response = _post(client, b"x" * (MAX_RECEIPT_BYTES + 1))

    assert (response.status_code, response.json()["detail"]) == (413, "receipt_too_large")
    assert len(model.files) == 1


@pytest.mark.parametrize(
    ("content_type", "status"),
    [("application/pdf", 200), ("image/heic", 200), ("text/html", 415), ("image/gif", 415)],
)
def test_only_readable_types_reach_the_model(client, model, content_type, status):
    response = _post(client, content_type=content_type)

    assert response.status_code == status
    if status == 415:
        assert response.json()["detail"] == "Unsupported receipt content type"
    assert len(model.files) == (1 if status == 200 else 0)


def test_reading_is_off_without_a_model(client):
    _install(client, None)

    response = _post(client)

    assert response.status_code == 503
    assert response.json()["detail"] == "Receipt reading is not configured"


@pytest.mark.parametrize("consent", [None, "declined"])
def test_no_consent_means_the_file_never_leaves(client, session, user, model, consent):
    user.receipt_consent = consent
    session.add(user)
    session.commit()

    response = _post(client)

    assert (response.status_code, response.json()["detail"]) == (403, "receipt_consent_required")
    assert model.files == []


@pytest.mark.parametrize("consent", [None, "granted", "declined"])
def test_no_flag_means_the_file_never_leaves(client, session, user, model, consent):
    user.receipt_consent = consent
    session.add(user)
    session.delete(session.exec(select(UserFeature)).one())
    session.commit()

    response = _post(client)

    assert response.status_code == 403
    assert response.json()["detail"] == "ai_receipt_scanning feature not enabled"
    assert model.files == []


def test_a_stranger_cannot_scan_into_the_list(other_client, session):
    model = _Model(session)
    _install(other_client, model)

    assert _post(other_client).status_code == 403
    assert model.files == []
