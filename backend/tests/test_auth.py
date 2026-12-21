from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.db.models import User


def test_sync_creates_new_user(session: Session, client: TestClient, user: User):
    response = client.post("/auth/sync")
    assert response.status_code == 200
    data = response.json()
    assert data["email"] == user.email
    assert data["display_name"] == user.display_name


def test_sync_is_idempotent(session: Session, client: TestClient, user: User):
    client.post("/auth/sync")
    client.post("/auth/sync")
    users = session.exec(select(User)).all()
    matching = [u for u in users if u.email == user.email]
    assert len(matching) == 1


def test_sync_returns_features_list(session: Session, client: TestClient, user: User):
    response = client.post("/auth/sync")
    assert response.status_code == 200
    data = response.json()
    assert "features" in data
    assert isinstance(data["features"], list)


def test_users_me_returns_features(session: Session, client: TestClient, user: User):
    response = client.get("/users/me")
    assert response.status_code == 200
    data = response.json()
    assert "features" in data
    assert isinstance(data["features"], list)


def test_sync_returns_null_consent_when_never_asked(client: TestClient, user: User):
    response = client.post("/auth/sync")
    assert response.status_code == 200
    data = response.json()
    assert "receipt_consent" in data
    assert data["receipt_consent"] is None


def test_put_receipt_consent_grants(client: TestClient, session: Session, user: User):
    response = client.put("/users/me/receipt-consent", json={"consent": "granted"})
    assert response.status_code == 200
    assert response.json()["receipt_consent"] == "granted"

    session.refresh(user)
    assert user.receipt_consent == "granted"
    assert user.receipt_consent_at is not None


def test_put_receipt_consent_declines(client: TestClient, session: Session, user: User):
    response = client.put("/users/me/receipt-consent", json={"consent": "declined"})
    assert response.status_code == 200
    assert response.json()["receipt_consent"] == "declined"

    session.refresh(user)
    assert user.receipt_consent == "declined"
    assert user.receipt_consent_at is not None


def test_put_receipt_consent_is_idempotent(client: TestClient, session: Session, user: User):
    client.put("/users/me/receipt-consent", json={"consent": "granted"})
    response = client.put("/users/me/receipt-consent", json={"consent": "granted"})
    assert response.status_code == 200
    assert response.json()["receipt_consent"] == "granted"


def test_put_receipt_consent_retoggle_restamps_timestamp(
    client: TestClient, session: Session, user: User
):
    client.put("/users/me/receipt-consent", json={"consent": "granted"})
    session.refresh(user)

    user.receipt_consent_at = datetime(2020, 1, 1, 0, 0, 0, tzinfo=UTC)
    session.add(user)
    session.commit()

    response = client.put("/users/me/receipt-consent", json={"consent": "declined"})
    assert response.status_code == 200
    assert response.json()["receipt_consent"] == "declined"

    session.refresh(user)
    assert user.receipt_consent == "declined"
    assert user.receipt_consent_at > datetime(2020, 1, 1, 0, 0, 0, tzinfo=UTC)


def test_put_receipt_consent_rejects_unknown_values(client: TestClient):
    response = client.put("/users/me/receipt-consent", json={"consent": "maybe"})
    assert response.status_code == 422


def test_users_me_carries_consent_decision(client: TestClient, session: Session, user: User):
    user.receipt_consent = "declined"
    session.add(user)
    session.commit()

    response = client.get("/users/me")
    assert response.status_code == 200
    assert response.json()["receipt_consent"] == "declined"


@pytest.mark.parametrize("consent", ["granted", "declined"])
def test_put_classify_consent_records_the_decision(
    client: TestClient, session: Session, user: User, consent: str
):
    response = client.put("/users/me/classify-consent", json={"consent": consent})
    assert response.status_code == 200
    assert response.json()["classify_consent"] == consent
    assert response.json()["receipt_consent"] is None

    session.refresh(user)
    assert user.classify_consent == consent
    assert user.classify_consent_at is not None
    assert user.receipt_consent is None


def test_put_classify_consent_restamps_the_timestamp(
    client: TestClient, session: Session, user: User
):
    client.put("/users/me/classify-consent", json={"consent": "granted"})
    session.refresh(user)
    user.classify_consent_at = datetime(2020, 1, 1, tzinfo=UTC)
    session.add(user)
    session.commit()

    client.put("/users/me/classify-consent", json={"consent": "granted"})

    session.refresh(user)
    assert user.classify_consent_at > datetime(2020, 1, 1, tzinfo=UTC)


def test_put_classify_consent_rejects_unknown_values(client: TestClient):
    response = client.put("/users/me/classify-consent", json={"consent": "maybe"})
    assert response.status_code == 422


def test_users_me_carries_the_classify_consent(client: TestClient, session: Session, user: User):
    assert client.get("/users/me").json()["classify_consent"] is None
    user.classify_consent = "granted"
    session.add(user)
    session.commit()

    assert client.get("/users/me").json()["classify_consent"] == "granted"


def test_sync_returns_the_photo_and_the_users_own_flags(
    session: Session, client: TestClient, user: User, other_user: User
):
    from app.db.models import UserFeature

    user.photo_url = "https://example.com/me.png"
    session.add(user)
    session.add(
        UserFeature(user_id=user.id, feature="monthly_report", enabled=True, granted_by="admin")
    )
    session.add(
        UserFeature(
            user_id=other_user.id, feature="ai_receipt_scanning", enabled=True, granted_by="admin"
        )
    )
    session.commit()

    data = client.post("/auth/sync").json()
    assert data["photo_url"] == "https://example.com/me.png"
    assert "monthly_report" in data["features"]
    assert "ai_receipt_scanning" not in data["features"]
