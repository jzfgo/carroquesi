from collections.abc import Iterator
from datetime import UTC, datetime
from unittest.mock import MagicMock

import pytest
from sqlmodel import Session

from app.core.config import get_settings
from app.db.models import List, ListMember, Purchase, ReceiptScan
from app.db.models import UserFeature as _UserFeature
from app.services import receipt_storage

LIST_ID = "list-receipt-files"
SCAN_ID = "scan-under-test"
SIGNED_URL = "https://signed.example/url"


@pytest.fixture(autouse=True)
def enable_receipt_flag(session, user):
    row = _UserFeature(
        user_id=user.id,
        feature="ai_receipt_scanning",
        enabled=True,
        granted_by="admin",
    )
    user.receipt_consent = "granted"
    user.receipt_consent_at = datetime.now(UTC)
    session.add_all([row, user])
    session.commit()


@pytest.fixture(autouse=True)
def seed_list(session, user):
    lst = List(id=LIST_ID, name="Files List", owner_id=user.id)
    member = ListMember(list_id=LIST_ID, user_id=user.id)
    scan = ReceiptScan(id=SCAN_ID, list_id=LIST_ID, scanned_by=user.id, store="Mercadona")
    session.add_all([lst, member, scan])
    session.commit()


@pytest.fixture(autouse=True)
def mock_storage(monkeypatch) -> Iterator[MagicMock]:
    monkeypatch.setattr(get_settings(), "receipt_storage_bucket", "test-bucket")
    client = MagicMock()
    client.bucket.return_value.blob.return_value.generate_signed_url.return_value = SIGNED_URL
    monkeypatch.setattr(receipt_storage, "_get_client", lambda: client)
    yield client


@pytest.fixture(name="other_list_and_scan")
def other_list_and_scan_fixture(session: Session, other_user):
    lst = List(id="list-files-other", name="Other List", owner_id=other_user.id)
    member = ListMember(list_id="list-files-other", user_id=other_user.id)
    scan = ReceiptScan(id="scan-other", list_id="list-files-other", scanned_by=other_user.id)
    session.add_all([lst, member, scan])
    session.commit()


def _stored_scan(session: Session) -> ReceiptScan:
    scan = session.get_one(ReceiptScan, SCAN_ID)
    scan.file_path = f"receipts/{LIST_ID}/{SCAN_ID}.jpg"
    scan.file_content_type = "image/jpeg"
    session.add(scan)
    session.commit()
    return scan


def test_file_url_answers_the_signed_url_and_metadata(client, session, mock_storage):
    _stored_scan(session)

    response = client.get(f"/lists/{LIST_ID}/receipts/{SCAN_ID}/file-url")
    assert response.status_code == 200
    assert response.json() == {"url": SIGNED_URL, "content_type": "image/jpeg", "pages": None}
    blob = mock_storage.bucket.return_value.blob
    blob.assert_called_once_with(f"receipts/{LIST_ID}/{SCAN_ID}.jpg")
    assert blob.return_value.generate_signed_url.call_args.kwargs["method"] == "GET"


def test_file_url_carries_the_pdf_page_count(client, session):
    scan = _stored_scan(session)
    scan.file_path = f"receipts/{LIST_ID}/{SCAN_ID}.pdf"
    scan.file_content_type = "application/pdf"
    scan.file_pages = 4
    session.add(scan)
    session.commit()

    body = client.get(f"/lists/{LIST_ID}/receipts/{SCAN_ID}/file-url").json()
    assert body["content_type"] == "application/pdf"
    assert body["pages"] == 4


def test_file_url_needs_no_flag_or_consent(client, session, user):
    _stored_scan(session)
    user.receipt_consent = "declined"
    session.add(user)
    session.commit()

    assert client.get(f"/lists/{LIST_ID}/receipts/{SCAN_ID}/file-url").status_code == 200


def test_file_url_returns_404_when_no_file_was_stored(client):
    assert client.get(f"/lists/{LIST_ID}/receipts/{SCAN_ID}/file-url").status_code == 404


def test_file_url_returns_404_when_the_content_type_is_missing(client, session):
    scan = _stored_scan(session)
    scan.file_content_type = None
    session.add(scan)
    session.commit()

    assert client.get(f"/lists/{LIST_ID}/receipts/{SCAN_ID}/file-url").status_code == 404


def test_file_url_returns_404_for_an_unknown_scan(client):
    assert client.get(f"/lists/{LIST_ID}/receipts/no-such-scan/file-url").status_code == 404


def test_file_url_returns_404_for_another_lists_scan(client, session, other_list_and_scan):
    scan = session.get_one(ReceiptScan, "scan-other")
    scan.file_path = "receipts/list-files-other/scan-other.jpg"
    scan.file_content_type = "image/jpeg"
    session.add(scan)
    session.commit()

    assert client.get(f"/lists/{LIST_ID}/receipts/scan-other/file-url").status_code == 404


def test_file_url_returns_503_when_storage_unconfigured(client, session, monkeypatch):
    _stored_scan(session)
    monkeypatch.setattr(get_settings(), "receipt_storage_bucket", "")

    assert client.get(f"/lists/{LIST_ID}/receipts/{SCAN_ID}/file-url").status_code == 503


def test_file_url_returns_403_for_a_non_member(other_client, session):
    _stored_scan(session)
    assert other_client.get(f"/lists/{LIST_ID}/receipts/{SCAN_ID}/file-url").status_code == 403


def test_thumb_url_answers_the_miniatures_signed_url(client, session, monkeypatch):
    _stored_scan(session)
    calls = []

    def fake(list_id, scan_id, file_path):
        calls.append((list_id, scan_id, file_path))
        return "https://signed.example/thumb"

    monkeypatch.setattr(receipt_storage, "thumbnail_download_url", fake)

    response = client.get(f"/lists/{LIST_ID}/receipts/{SCAN_ID}/thumb-url")

    assert response.status_code == 200
    assert response.json() == {"url": "https://signed.example/thumb"}
    assert calls == [(LIST_ID, SCAN_ID, f"receipts/{LIST_ID}/{SCAN_ID}.jpg")]


def test_thumb_url_releases_the_database_before_it_reaches_the_bucket(client, session, monkeypatch):
    _stored_scan(session)
    held = []

    def fake(*_):
        held.append(session.in_transaction())
        return SIGNED_URL

    monkeypatch.setattr(receipt_storage, "thumbnail_download_url", fake)

    assert client.get(f"/lists/{LIST_ID}/receipts/{SCAN_ID}/thumb-url").status_code == 200
    assert held == [False]


def test_thumb_url_returns_404_when_no_miniature_can_be_made(client, session, monkeypatch):
    _stored_scan(session)
    monkeypatch.setattr(receipt_storage, "thumbnail_download_url", lambda *a: None)

    assert client.get(f"/lists/{LIST_ID}/receipts/{SCAN_ID}/thumb-url").status_code == 404


def test_thumb_url_answers_404_for_a_pdf_without_downloading_it(client, session, monkeypatch):
    scan = _stored_scan(session)
    scan.file_path = f"receipts/{LIST_ID}/{SCAN_ID}.pdf"
    scan.file_content_type = "application/pdf"
    session.add(scan)
    session.commit()
    calls = []
    monkeypatch.setattr(receipt_storage, "thumbnail_download_url", lambda *a: calls.append(a))

    assert client.get(f"/lists/{LIST_ID}/receipts/{SCAN_ID}/thumb-url").status_code == 404
    assert calls == []


def test_thumb_url_needs_no_flag_or_consent(client, session, user, monkeypatch):
    _stored_scan(session)
    user.receipt_consent = "declined"
    session.add(user)
    session.commit()
    monkeypatch.setattr(receipt_storage, "thumbnail_download_url", lambda *a: "u")

    assert client.get(f"/lists/{LIST_ID}/receipts/{SCAN_ID}/thumb-url").status_code == 200


def test_thumb_url_returns_404_when_no_file_was_stored(client):
    assert client.get(f"/lists/{LIST_ID}/receipts/{SCAN_ID}/thumb-url").status_code == 404


def test_thumb_url_returns_404_for_an_unknown_scan(client):
    assert client.get(f"/lists/{LIST_ID}/receipts/no-such-scan/thumb-url").status_code == 404


def test_thumb_url_returns_404_for_another_lists_scan(
    client, session, other_list_and_scan, monkeypatch
):
    scan = session.get_one(ReceiptScan, "scan-other")
    scan.file_path = "receipts/list-files-other/scan-other.jpg"
    scan.file_content_type = "image/jpeg"
    session.add(scan)
    session.commit()
    monkeypatch.setattr(
        receipt_storage, "thumbnail_download_url", lambda *_: "https://signed.example/thumb"
    )

    assert client.get(f"/lists/{LIST_ID}/receipts/scan-other/thumb-url").status_code == 404


def test_thumb_url_returns_503_when_storage_unconfigured(client, session, monkeypatch):
    _stored_scan(session)
    monkeypatch.setattr(get_settings(), "receipt_storage_bucket", "")

    assert client.get(f"/lists/{LIST_ID}/receipts/{SCAN_ID}/thumb-url").status_code == 503


def test_thumb_url_returns_403_for_a_non_member(other_client, session):
    _stored_scan(session)
    assert other_client.get(f"/lists/{LIST_ID}/receipts/{SCAN_ID}/thumb-url").status_code == 403


PURCHASE_ID = "purchase-files"


@pytest.fixture(name="trip_with_scans")
def trip_with_scans_fixture(session: Session, user):
    trip = Purchase(
        id=PURCHASE_ID,
        list_id=LIST_ID,
        tears_off_at=datetime(2026, 4, 12, 0, 0, tzinfo=UTC),
        closed_at=datetime(2026, 4, 11, 19, 0, tzinfo=UTC),
        store="Mercadona",
        total=42.5,
    )
    with_file = ReceiptScan(
        id="scan-with-file",
        list_id=LIST_ID,
        scanned_by=user.id,
        store="Mercadona",
        receipt_at=datetime(2026, 4, 11, 17, 42, tzinfo=UTC),
        receipt_total=42.5,
        purchase_id=PURCHASE_ID,
        file_path=f"receipts/{LIST_ID}/scan-with-file.pdf",
        file_content_type="application/pdf",
        file_pages=2,
        created_at=datetime(2026, 4, 11, 18, 0, tzinfo=UTC),
    )
    without_file = ReceiptScan(
        id="scan-without-file",
        list_id=LIST_ID,
        scanned_by=user.id,
        purchase_id=PURCHASE_ID,
        created_at=datetime(2026, 4, 11, 18, 5, tzinfo=UTC),
    )
    session.add_all([trip, without_file, with_file])
    session.commit()


def test_purchase_scans_lists_the_trips_scans_oldest_first(client, trip_with_scans):
    response = client.get(f"/lists/{LIST_ID}/purchases/{PURCHASE_ID}/receipt-scans")
    assert response.status_code == 200
    body = response.json()
    assert [scan["id"] for scan in body] == ["scan-with-file", "scan-without-file"]

    first = body[0]
    assert first["store"] == "Mercadona"
    assert first["receipt_at"] == "2026-04-11T17:42:00Z"
    assert first["receipt_total"] == pytest.approx(42.5)
    assert first["has_file"] is True
    assert first["file_content_type"] == "application/pdf"
    assert first["file_pages"] == 2
    assert first["created_at"] == "2026-04-11T18:00:00Z"
    assert "file_path" not in first
    assert "url" not in first

    second = body[1]
    assert second["has_file"] is False
    assert second["file_content_type"] is None
    assert second["file_pages"] is None


def test_purchase_scans_excludes_unlinked_scans(client, trip_with_scans):
    body = client.get(f"/lists/{LIST_ID}/purchases/{PURCHASE_ID}/receipt-scans").json()
    assert all(scan["id"] != SCAN_ID for scan in body)


def test_purchase_scans_answers_an_empty_list_for_a_scanless_trip(client, session):
    trip = Purchase(
        id="purchase-bare", list_id=LIST_ID, tears_off_at=datetime(2026, 4, 12, tzinfo=UTC)
    )
    session.add(trip)
    session.commit()

    response = client.get(f"/lists/{LIST_ID}/purchases/purchase-bare/receipt-scans")
    assert response.status_code == 200
    assert response.json() == []


def test_purchase_scans_needs_no_flag_or_consent(client, session, user, trip_with_scans):
    user.receipt_consent = "declined"
    session.add(user)
    session.commit()

    response = client.get(f"/lists/{LIST_ID}/purchases/{PURCHASE_ID}/receipt-scans")
    assert response.status_code == 200


def test_purchase_scans_returns_404_for_an_unknown_purchase(client):
    response = client.get(f"/lists/{LIST_ID}/purchases/no-such-purchase/receipt-scans")
    assert response.status_code == 404


def test_purchase_scans_returns_404_for_another_lists_purchase(
    client, session, other_user, second_list
):
    trip = Purchase(
        id="purchase-foreign",
        list_id=second_list["id"],
        tears_off_at=datetime(2026, 4, 12, tzinfo=UTC),
    )
    session.add(trip)
    session.commit()

    response = client.get(f"/lists/{LIST_ID}/purchases/purchase-foreign/receipt-scans")
    assert response.status_code == 404


def test_purchase_scans_returns_403_for_a_non_member(other_client, trip_with_scans):
    response = other_client.get(f"/lists/{LIST_ID}/purchases/{PURCHASE_ID}/receipt-scans")
    assert response.status_code == 403
