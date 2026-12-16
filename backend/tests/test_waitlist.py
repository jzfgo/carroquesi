import smtplib
from datetime import UTC

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.core.config import get_settings
from app.db.models import List, ListInvite, User
from app.db.session import get_session
from app.db.waitlist_models import WaitlistSignup
from app.services import admin_notifications, mailer
from app.services.mailer import Email
from tests.conftest import _make_client


@pytest.fixture(name="admin_user")
def admin_user_fixture(session: Session) -> User:
    u = User(firebase_uid="uid-admin", display_name="Admin", email="admin@example.com")
    session.add(u)
    session.commit()
    session.refresh(u)
    object.__setattr__(u, "is_admin", True)
    return u


@pytest.fixture(name="admin_client")
def admin_client_fixture(session: Session, admin_user: User):
    client = _make_client(session, admin_user)
    with client:
        yield client


def test_waitlist_signup_stores_clean_email(client: TestClient, session: Session):
    response = client.post("/waitlist", json={"email": "  TEST@example.com  "})
    assert response.status_code == 200
    data = response.json()
    assert data["id"]
    assert data["email"] == "test@example.com"
    assert data["created_at"]

    stored = session.exec(select(WaitlistSignup)).one()
    assert stored.email == "test@example.com"


def test_waitlist_signup_updates_invite_token_on_existing_entry(
    client: TestClient, session: Session
):
    client.post("/waitlist", json={"email": "user@example.com"})
    response = client.post(
        "/waitlist", json={"email": "user@example.com", "invite_token": "inv-abc"}
    )
    assert response.status_code == 200
    assert response.json()["invite_token"] == "inv-abc"

    stored = session.exec(select(WaitlistSignup)).one()
    assert stored.invite_token == "inv-abc"


def test_waitlist_signup_does_not_overwrite_existing_invite_token(
    client: TestClient, session: Session
):
    client.post("/waitlist", json={"email": "user@example.com", "invite_token": "original"})
    response = client.post(
        "/waitlist", json={"email": "user@example.com", "invite_token": "new-token"}
    )
    assert response.status_code == 200
    assert response.json()["invite_token"] == "original"


def test_waitlist_signup_silent_dedup(client: TestClient, session: Session):
    client.post("/waitlist", json={"email": "test@example.com"})
    response = client.post("/waitlist", json={"email": "TEST@example.com"})
    assert response.status_code == 200

    signups = session.exec(select(WaitlistSignup)).all()
    assert len(signups) == 1


def test_waitlist_signup_stores_invite_token(client: TestClient, session: Session):
    response = client.post(
        "/waitlist", json={"email": "user@example.com", "invite_token": "inv-abc123"}
    )
    assert response.status_code == 200
    data = response.json()
    assert data["invite_token"] == "inv-abc123"

    stored = session.exec(select(WaitlistSignup)).one()
    assert stored.invite_token == "inv-abc123"


def test_waitlist_signup_without_invite_token(client: TestClient, session: Session):
    response = client.post("/waitlist", json={"email": "user@example.com"})
    assert response.status_code == 200
    assert response.json()["invite_token"] is None


def test_waitlist_signup_invalid_email(client: TestClient, session: Session):
    response = client.post("/waitlist", json={"email": "not-an-email"})
    assert response.status_code == 422
    assert session.exec(select(WaitlistSignup)).all() == []


def test_list_signups_requires_admin(
    client: TestClient, admin_client: TestClient, session: Session
):
    session.add(WaitlistSignup(email="wait1@example.com"))
    session.add(WaitlistSignup(email="wait2@example.com"))
    session.commit()

    resp1 = client.get("/waitlist/signups")
    assert resp1.status_code == 403

    resp2 = admin_client.get("/waitlist/signups")
    assert resp2.status_code == 200
    data = resp2.json()
    assert len(data) == 2
    assert data[0]["email"] == "wait2@example.com"


def test_get_current_user_gate_blocked(session: Session, monkeypatch):
    from app.dependencies import CurrentUser

    monkeypatch.setattr(get_settings(), "waitlist_enabled", True)

    gate_app = FastAPI()

    @gate_app.get("/test-gate")
    def test_gate(current_user: CurrentUser):
        return {"id": current_user.id}

    def _get_session():
        yield session

    gate_app.dependency_overrides[get_session] = _get_session

    monkeypatch.setattr(
        "app.dependencies.verify_id_token",
        lambda token: {"uid": "new-uid-123", "email": "new@example.com", "name": "New User"},
    )

    with TestClient(gate_app, raise_server_exceptions=False) as client:
        resp = client.get("/test-gate", headers={"Authorization": "Bearer some-token"})

    assert resp.status_code == 403
    assert resp.json()["detail"] == "waitlist"


def test_get_current_user_gate_allowed_for_existing(session: Session, monkeypatch):
    from app.dependencies import CurrentUser

    monkeypatch.setattr(get_settings(), "waitlist_enabled", True)

    existing_user = User(
        firebase_uid="existing-uid", display_name="Existing", email="existing@example.com"
    )
    session.add(existing_user)
    session.commit()
    session.refresh(existing_user)

    gate_app = FastAPI()

    @gate_app.get("/test-gate")
    def test_gate(current_user: CurrentUser):
        return {"id": current_user.id}

    def _get_session():
        yield session

    gate_app.dependency_overrides[get_session] = _get_session

    monkeypatch.setattr(
        "app.dependencies.verify_id_token",
        lambda token: {"uid": "existing-uid", "email": "existing@example.com", "name": "Existing"},
    )

    with TestClient(gate_app, raise_server_exceptions=False) as client:
        resp = client.get("/test-gate", headers={"Authorization": "Bearer some-token"})

    assert resp.status_code == 200
    assert resp.json()["id"] == existing_user.id


def test_get_current_user_gate_allowed_for_new_admin(session: Session, monkeypatch):
    from app.dependencies import CurrentUser

    monkeypatch.setattr(get_settings(), "waitlist_enabled", True)

    gate_app = FastAPI()

    @gate_app.get("/test-gate")
    def test_gate(current_user: CurrentUser):
        return {"id": current_user.id, "is_admin": getattr(current_user, "is_admin", False)}

    def _get_session():
        yield session

    gate_app.dependency_overrides[get_session] = _get_session

    monkeypatch.setattr(
        "app.dependencies.verify_id_token",
        lambda token: {
            "uid": "new-admin-uid",
            "email": "admin@example.com",
            "name": "New Admin",
            "is_admin": True,
        },
    )

    with TestClient(gate_app, raise_server_exceptions=False) as client:
        resp = client.get("/test-gate", headers={"Authorization": "Bearer some-token"})

    assert resp.status_code == 200
    assert resp.json()["is_admin"] is True


def test_get_current_user_gate_allowed_for_approved_waitlist_user(session: Session, monkeypatch):
    from datetime import datetime

    from app.dependencies import CurrentUser

    monkeypatch.setattr(get_settings(), "waitlist_enabled", True)

    signup = WaitlistSignup(email="approved-waitlist@example.com", allowed_at=datetime.now(UTC))
    session.add(signup)
    session.commit()

    gate_app = FastAPI()

    @gate_app.get("/test-gate")
    def test_gate(current_user: CurrentUser):
        return {"id": current_user.id, "email": current_user.email}

    def _get_session():
        yield session

    gate_app.dependency_overrides[get_session] = _get_session

    monkeypatch.setattr(
        "app.dependencies.verify_id_token",
        lambda token: {
            "uid": "new-approved-uid",
            "email": "approved-waitlist@example.com",
            "name": "Approved User",
        },
    )

    with TestClient(gate_app, raise_server_exceptions=False) as client:
        resp = client.get("/test-gate", headers={"Authorization": "Bearer some-token"})

    assert resp.status_code == 200
    assert resp.json()["email"] == "approved-waitlist@example.com"


def test_get_current_user_gate_blocked_for_unapproved_waitlist_user(session: Session, monkeypatch):
    from app.dependencies import CurrentUser

    monkeypatch.setattr(get_settings(), "waitlist_enabled", True)

    signup = WaitlistSignup(email="unapproved-waitlist@example.com", allowed_at=None)
    session.add(signup)
    session.commit()

    gate_app = FastAPI()

    @gate_app.get("/test-gate")
    def test_gate(current_user: CurrentUser):
        return {"id": current_user.id}

    def _get_session():
        yield session

    gate_app.dependency_overrides[get_session] = _get_session

    monkeypatch.setattr(
        "app.dependencies.verify_id_token",
        lambda token: {
            "uid": "new-unapproved-uid",
            "email": "unapproved-waitlist@example.com",
            "name": "Unapproved User",
        },
    )

    with TestClient(gate_app, raise_server_exceptions=False) as client:
        resp = client.get("/test-gate", headers={"Authorization": "Bearer some-token"})

    assert resp.status_code == 403
    assert resp.json()["detail"] == "waitlist"


def test_waitlist_signup_returns_the_row_a_concurrent_signup_wrote(
    client: TestClient, session: Session, lose_commit_race
):
    session.add(WaitlistSignup(email="other@example.com"))
    session.commit()
    lose_commit_race(WaitlistSignup(email="race@example.com", invite_token="theirs"))

    response = client.post("/waitlist", json={"email": "race@example.com"})

    assert response.status_code == 200
    assert response.json()["email"] == "race@example.com"
    assert response.json()["invite_token"] == "theirs"


def test_waitlist_signup_503_when_the_write_fails_with_no_row_to_return(
    client: TestClient, lose_commit_race
):
    lose_commit_race()

    response = client.post("/waitlist", json={"email": "lost@example.com"})

    assert response.status_code == 503


@pytest.fixture(name="sent_admin_emails")
def sent_admin_emails_fixture(monkeypatch) -> list[Email]:
    captured: list[Email] = []

    def fake_send(email: Email, *, timeout: float = mailer.TIMEOUT_SECONDS) -> bool:
        captured.append(email)
        return True

    settings = get_settings()
    monkeypatch.setattr(settings, "admin_notification_email", "admin@example.com")
    monkeypatch.setattr(settings, "smtp_host", "smtp.example.com")
    monkeypatch.setattr(settings, "email_from", "CarroQueSí <informes@example.com>")
    monkeypatch.setattr(mailer, "send", fake_send)
    return captured


def test_waitlist_signup_notifies_admin_on_new_signup(
    client: TestClient, sent_admin_emails: list[Email]
):
    response = client.post("/waitlist", json={"email": "new@example.com"})

    assert response.status_code == 200
    assert len(sent_admin_emails) == 1
    assert sent_admin_emails[0].subject == "Nueva alta en la lista de espera: new@example.com"


def test_waitlist_signup_with_invite_includes_list_and_inviter_in_email(
    client: TestClient, session: Session, user: User, sent_admin_emails: list[Email]
):
    lst = List(name="Compra casa", owner_id=user.id)
    session.add(lst)
    session.flush()
    session.add(ListInvite(id="inv-live", list_id=lst.id, invited_by=user.id))
    session.commit()

    response = client.post(
        "/waitlist", json={"email": "invited@example.com", "invite_token": "inv-live"}
    )

    assert response.status_code == 200
    assert len(sent_admin_emails) == 1
    assert "Compra casa" in sent_admin_emails[0].text
    assert user.email in sent_admin_emails[0].text


def test_waitlist_signup_does_not_notify_on_silent_duplicate(
    client: TestClient, sent_admin_emails: list[Email]
):
    client.post("/waitlist", json={"email": "dup@example.com"})
    sent_admin_emails.clear()

    response = client.post("/waitlist", json={"email": "DUP@example.com"})

    assert response.status_code == 200
    assert sent_admin_emails == []


def test_waitlist_signup_notifies_when_first_invite_token_is_added_to_existing(
    client: TestClient, sent_admin_emails: list[Email]
):
    client.post("/waitlist", json={"email": "user@example.com"})
    sent_admin_emails.clear()

    resp_added = client.post(
        "/waitlist", json={"email": "user@example.com", "invite_token": "inv-1"}
    )
    assert resp_added.status_code == 200
    assert len(sent_admin_emails) == 1
    assert sent_admin_emails[0].subject == "Invitación añadida en lista de espera: user@example.com"

    sent_admin_emails.clear()
    resp_second = client.post(
        "/waitlist", json={"email": "user@example.com", "invite_token": "inv-2"}
    )
    assert resp_second.status_code == 200
    assert sent_admin_emails == []


def test_waitlist_signup_does_not_notify_on_concurrent_race(
    client: TestClient, session: Session, lose_commit_race, sent_admin_emails: list[Email]
):
    session.add(WaitlistSignup(email="other@example.com"))
    session.commit()
    lose_commit_race(WaitlistSignup(email="race@example.com"))

    response = client.post("/waitlist", json={"email": "race@example.com"})

    assert response.status_code == 200
    assert sent_admin_emails == []


def test_waitlist_signup_succeeds_when_email_delivery_fails(
    client: TestClient, session: Session, monkeypatch
):
    settings = get_settings()
    monkeypatch.setattr(settings, "admin_notification_email", "admin@example.com")
    monkeypatch.setattr(settings, "smtp_host", "smtp.example.com")
    monkeypatch.setattr(settings, "smtp_port", 465)
    monkeypatch.setattr(settings, "email_from", "CarroQueSí <informes@example.com>")

    attempts = 0

    def boom(*args, **kwargs):
        nonlocal attempts
        attempts += 1
        raise TimeoutError("smtp timed out")

    monkeypatch.setattr(smtplib, "SMTP_SSL", boom)

    response = client.post("/waitlist", json={"email": "resilient@example.com"})

    assert response.status_code == 200
    assert attempts == 1
    assert session.exec(select(WaitlistSignup)).one().email == "resilient@example.com"


@pytest.fixture(name="notifier_db_dies")
def notifier_db_dies_fixture(session: Session, monkeypatch, sent_admin_emails: list[Email]):
    real_rollback = session.rollback

    def lookup_fails(*args, **kwargs):
        raise RuntimeError("db vanished")

    def rollback_then_lose_connection():
        real_rollback()

        def dead_execute(*args, **kwargs):
            raise RuntimeError("connection lost")

        monkeypatch.setattr(session, "execute", dead_execute)

    monkeypatch.setattr(admin_notifications, "_invite_summary", lookup_fails)
    monkeypatch.setattr(session, "rollback", rollback_then_lose_connection)


def test_waitlist_signup_answers_when_the_notifier_loses_the_database(
    client: TestClient, notifier_db_dies
):
    response = client.post("/waitlist", json={"email": "new@example.com", "invite_token": "inv-x"})

    assert response.status_code == 200
    assert response.json()["email"] == "new@example.com"
    assert response.json()["invite_token"] == "inv-x"


def test_waitlist_invite_added_answers_when_the_notifier_loses_the_database(
    client: TestClient, session: Session, request: pytest.FixtureRequest
):
    session.add(WaitlistSignup(email="user@example.com"))
    session.commit()
    request.getfixturevalue("notifier_db_dies")

    response = client.post("/waitlist", json={"email": "user@example.com", "invite_token": "inv-x"})

    assert response.status_code == 200
    assert response.json()["email"] == "user@example.com"
    assert response.json()["invite_token"] == "inv-x"
