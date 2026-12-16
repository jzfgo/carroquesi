import smtplib

from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.core.config import get_settings
from app.db.models import FeedbackSubmission, User
from app.services import mailer
from app.services.mailer import Email


def test_create_feedback_persists_for_current_user(
    client: TestClient,
    session: Session,
    user: User,
):
    response = client.post(
        "/feedback",
        json={"message": "The receipt flow is confusing", "email": "me@example.com"},
        headers={"user-agent": "pytest-browser"},
    )

    assert response.status_code == 200
    data = response.json()
    assert data["id"]
    assert data["created_at"]

    stored = session.exec(select(FeedbackSubmission)).one()
    assert stored.user_id == user.id
    assert stored.message == "The receipt flow is confusing"
    assert stored.email == "me@example.com"
    assert stored.source == "manual"
    assert stored.user_agent == "pytest-browser"


def test_create_feedback_trims_message_and_blank_email(
    client: TestClient,
    session: Session,
    user: User,
):
    response = client.post(
        "/feedback",
        json={"message": "  Great work  ", "email": "   "},
    )

    assert response.status_code == 200
    stored = session.exec(select(FeedbackSubmission)).one()
    assert stored.user_id == user.id
    assert stored.message == "Great work"
    assert stored.email is None


def test_create_feedback_rejects_blank_message(
    client: TestClient,
    session: Session,
):
    response = client.post("/feedback", json={"message": "   "})

    assert response.status_code == 422
    assert session.exec(select(FeedbackSubmission)).all() == []


def test_create_feedback_keeps_the_source(client: TestClient, session: Session):
    client.post("/feedback", json={"message": "Hola", "source": "shake"})
    assert session.exec(select(FeedbackSubmission)).one().source == "shake"


def test_create_feedback_notifies_admin(client: TestClient, user: User, monkeypatch):
    sent: list[Email] = []

    def fake_send(email: Email, *, timeout: float = mailer.TIMEOUT_SECONDS) -> bool:
        sent.append(email)
        return True

    settings = get_settings()
    monkeypatch.setattr(settings, "admin_notification_email", "admin@example.com")
    monkeypatch.setattr(settings, "smtp_host", "smtp.example.com")
    monkeypatch.setattr(settings, "email_from", "CarroQueSí <informes@example.com>")
    monkeypatch.setattr(mailer, "send", fake_send)

    response = client.post(
        "/feedback",
        json={"message": "Me encanta", "email": "reply@example.com"},
        headers={"user-agent": "pytest-browser"},
    )

    assert response.status_code == 200
    assert len(sent) == 1
    email = sent[0]
    assert email.to == "admin@example.com"
    assert email.subject == f"Nuevo feedback de {user.display_name}"
    assert email.headers == {"Reply-To": "reply@example.com"}
    assert "Me encanta" in email.text
    assert "pytest-browser" in email.text


def test_create_feedback_succeeds_when_email_delivery_fails(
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

    response = client.post("/feedback", json={"message": "Sigue guardándose"})

    assert response.status_code == 200
    assert attempts == 1
    assert session.exec(select(FeedbackSubmission)).one().message == "Sigue guardándose"
