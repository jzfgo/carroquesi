from datetime import UTC, datetime

import pytest
from sqlmodel import Session

from app.core.config import get_settings
from app.db.models import FeedbackSubmission, List, ListInvite, User
from app.db.waitlist_models import WaitlistSignup
from app.services import admin_notifications, mailer
from app.services.mailer import Email


@pytest.fixture(name="sent")
def sent_fixture(monkeypatch) -> list[tuple[Email, float]]:
    captured: list[tuple[Email, float]] = []

    def fake_send(email: Email, *, timeout: float = mailer.TIMEOUT_SECONDS) -> bool:
        captured.append((email, timeout))
        return True

    settings = get_settings()
    monkeypatch.setattr(settings, "admin_notification_email", "admin@example.com")
    monkeypatch.setattr(settings, "smtp_host", "smtp.example.com")
    monkeypatch.setattr(settings, "email_from", "CarroQueSí <informes@example.com>")
    monkeypatch.setattr(settings, "report_default_timezone", "Europe/Madrid")
    monkeypatch.setattr(mailer, "send", fake_send)
    return captured


def test_recipients_splits_trims_and_skips_blanks(monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "admin_notification_email", " a@x.com , , b@x.com, ")
    assert admin_notifications.recipients() == ["a@x.com", "b@x.com"]

    monkeypatch.setattr(settings, "admin_notification_email", " ,  ")
    assert admin_notifications.recipients() == []

    monkeypatch.setattr(settings, "admin_notification_email", "")
    assert admin_notifications.recipients() == []


def test_waitlist_notification_sends_plain_and_html_with_timeout(
    session: Session, sent: list[tuple[Email, float]]
):
    signup = WaitlistSignup(
        email="ana@example.com",
        created_at=datetime(2026, 12, 16, 11, 5),
    )

    admin_notifications.notify_waitlist_signup(session, signup)

    assert len(sent) == 1
    email, timeout = sent[0]
    assert email.to == "admin@example.com"
    assert email.subject == "Nueva alta en la lista de espera: ana@example.com"
    assert timeout == 5.0
    assert "ana@example.com" in email.text
    assert "16/12/2026 12:05 CET" in email.text
    assert "ana@example.com" in email.html
    assert "16/12/2026 12:05 CET" in email.html
    assert "Invitación" not in email.text


def test_waitlist_notification_includes_invite_list_and_inviter(
    session: Session, sent: list[tuple[Email, float]]
):
    inviter = User(
        firebase_uid="uid-inviter",
        display_name="Ana & Co",
        email="inviter@example.com",
    )
    session.add(inviter)
    session.flush()
    lst = List(name="Compra <casa>", owner_id=inviter.id)
    session.add(lst)
    session.flush()
    invite = ListInvite(id="inv-123", list_id=lst.id, invited_by=inviter.id)
    session.add(invite)
    session.commit()

    signup = WaitlistSignup(
        email="guest@example.com",
        invite_token="inv-123",
        created_at=datetime(2026, 12, 16, 11, 5, tzinfo=UTC),
    )

    admin_notifications.notify_waitlist_signup(session, signup)

    ((email, _),) = sent
    assert "Compra <casa>" in email.text
    assert "Ana & Co" in email.text
    assert "inviter@example.com" in email.text
    assert "Compra &lt;casa&gt;" in email.html
    assert "Ana &amp; Co" in email.html
    assert "<casa>" not in email.html


def test_waitlist_notification_falls_back_to_raw_token_when_invite_missing(
    session: Session, sent: list[tuple[Email, float]]
):
    signup = WaitlistSignup(
        email="guest@example.com",
        invite_token="missing-tok",
        created_at=datetime(2026, 12, 16, 11, 5, tzinfo=UTC),
    )

    admin_notifications.notify_waitlist_signup(session, signup)

    ((email, _),) = sent
    assert "missing-tok" in email.text
    assert "missing-tok" in email.html


def test_waitlist_notification_handles_dangling_invite_list_or_inviter(
    session: Session, sent: list[tuple[Email, float]]
):
    inviter = User(firebase_uid="uid-only-inviter", display_name="Bob", email="bob@example.com")
    session.add(inviter)
    session.flush()
    lst = List(name="Solo lista", owner_id=inviter.id)
    session.add(lst)
    session.flush()
    session.add(ListInvite(id="inv-no-list", list_id="missing-list", invited_by=inviter.id))
    session.add(ListInvite(id="inv-no-user", list_id=lst.id, invited_by="missing-user"))
    session.add(
        ListInvite(id="inv-both-missing", list_id="missing-list", invited_by="missing-user")
    )
    session.commit()

    admin_notifications.notify_waitlist_signup(
        session,
        WaitlistSignup(
            email="a@example.com",
            invite_token="inv-no-list",
            created_at=datetime(2026, 12, 16, 11, 5, tzinfo=UTC),
        ),
    )
    admin_notifications.notify_waitlist_signup(
        session,
        WaitlistSignup(
            email="b@example.com",
            invite_token="inv-no-user",
            created_at=datetime(2026, 12, 16, 11, 5, tzinfo=UTC),
        ),
    )
    admin_notifications.notify_waitlist_signup(
        session,
        WaitlistSignup(
            email="c@example.com",
            invite_token="inv-both-missing",
            created_at=datetime(2026, 12, 16, 11, 5, tzinfo=UTC),
        ),
    )

    assert len(sent) == 3
    assert "Bob (bob@example.com)" in sent[0][0].text
    assert "Solo lista" in sent[1][0].text
    assert "inv-both-missing" in sent[2][0].text


def test_waitlist_notification_invite_added_subject(
    session: Session, sent: list[tuple[Email, float]]
):
    inviter = User(firebase_uid="uid-tok", display_name="Bea", email="bea@example.com")
    session.add(inviter)
    session.flush()
    lst = List(name="Casa", owner_id=inviter.id)
    session.add(lst)
    session.flush()
    session.add(ListInvite(id="tok-1", list_id=lst.id, invited_by=inviter.id))
    session.commit()
    signup = WaitlistSignup(
        email="ana@example.com",
        invite_token="tok-1",
        created_at=datetime(2026, 12, 16, 11, 5, tzinfo=UTC),
    )

    admin_notifications.notify_waitlist_signup(session, signup, invite_added=True)

    ((email, _),) = sent
    assert email.subject == "Invitación añadida en lista de espera: ana@example.com"
    assert "Alta original: 16/12/2026 12:05" in email.text
    assert "Fecha:" not in email.text


def test_feedback_notification_includes_reply_to_and_details(
    sent: list[tuple[Email, float]],
):
    user = User(
        firebase_uid="uid-ana",
        display_name="Ana García",
        email="ana.cuenta@example.com",
    )
    feedback = FeedbackSubmission(
        user_id=user.id,
        message="Me encanta la app",
        email="contacto@example.com",
        source="manual",
        user_agent="Mozilla/5.0 TestBrowser",
        created_at=datetime(2026, 12, 16, 11, 5, tzinfo=UTC),
    )

    admin_notifications.notify_feedback(feedback, user)

    assert len(sent) == 1
    email, timeout = sent[0]
    assert email.to == "admin@example.com"
    assert email.subject == "Nuevo feedback de Ana García"
    assert email.headers == {"Reply-To": "contacto@example.com"}
    assert timeout == 5.0
    for part in (email.text, email.html):
        assert "Me encanta la app" in part
        assert "Ana García" in part
        assert "ana.cuenta@example.com" in part
        assert "contacto@example.com" in part
        assert "manual" in part
        assert "Mozilla/5.0 TestBrowser" in part
        assert "16/12/2026 12:05 CET" in part


def test_feedback_notification_omits_reply_to_when_contact_email_missing(
    sent: list[tuple[Email, float]],
):
    user = User(
        firebase_uid="uid-ana",
        display_name="Ana",
        email="ana@example.com",
    )
    feedback = FeedbackSubmission(
        user_id=user.id,
        message="Sin email de contacto",
        email=None,
        source="manual",
        user_agent=None,
        created_at=datetime(2026, 12, 16, 11, 5, tzinfo=UTC),
    )

    admin_notifications.notify_feedback(feedback, user)

    ((email, _),) = sent
    assert "Reply-To" not in email.headers
    assert "No indicado" in email.text
    assert "No indicado" in email.html
    assert "Dispositivo" not in email.text
    assert "Dispositivo" not in email.html
    assert "ana@example.com" in email.text


def test_feedback_notification_falls_back_to_account_email_when_display_name_missing(
    sent: list[tuple[Email, float]],
):
    user = User(firebase_uid="uid-no-name", display_name="   ", email="alice@example.com")
    feedback = FeedbackSubmission(
        user_id=user.id,
        message="Hola",
        created_at=datetime(2026, 12, 16, 11, 5, tzinfo=UTC),
    )

    admin_notifications.notify_feedback(feedback, user)

    ((email, _),) = sent
    assert email.subject == "Nuevo feedback de alice@example.com"


def test_feedback_notification_flattens_newlines_in_headers_and_escapes_html_preserving_breaks(
    sent: list[tuple[Email, float]],
):
    user = User(
        firebase_uid="uid-crlf",
        display_name="Ana\r\nBcc: evil@example.com",
        email="ana@example.com",
    )
    feedback = FeedbackSubmission(
        user_id=user.id,
        message="Línea 1\n<script>alert(1)</script>",
        email="reply@example.com",
        created_at=datetime(2026, 12, 16, 11, 5, tzinfo=UTC),
    )

    admin_notifications.notify_feedback(feedback, user)

    ((email, _),) = sent
    assert "\r" not in email.subject
    assert "\n" not in email.subject
    assert email.subject == "Nuevo feedback de Ana Bcc: evil@example.com"
    assert "<script>" not in email.html
    assert "&lt;script&gt;alert(1)&lt;/script&gt;" in email.html
    assert "white-space:pre-wrap" in email.html or "<br>" in email.html


def test_invalid_timezone_falls_back_to_utc(
    session: Session, monkeypatch, sent: list[tuple[Email, float]]
):
    monkeypatch.setattr(get_settings(), "report_default_timezone", "Not/A_Zone")
    signup = WaitlistSignup(
        email="ana@example.com",
        created_at=datetime(2026, 12, 16, 11, 5, tzinfo=UTC),
    )

    admin_notifications.notify_waitlist_signup(session, signup)

    ((email, _),) = sent
    assert "16/12/2026 11:05 UTC" in email.text


def test_sends_one_email_per_recipient_and_skips_when_disabled(
    session: Session, monkeypatch, sent: list[tuple[Email, float]]
):
    settings = get_settings()
    monkeypatch.setattr(settings, "admin_notification_email", "one@example.com, two@example.com")
    signup = WaitlistSignup(
        email="ana@example.com",
        created_at=datetime(2026, 12, 16, 11, 5, tzinfo=UTC),
    )

    admin_notifications.notify_waitlist_signup(session, signup)
    assert [email.to for email, _ in sent] == ["one@example.com", "two@example.com"]

    sent.clear()
    monkeypatch.setattr(settings, "admin_notification_email", "")
    admin_notifications.notify_waitlist_signup(session, signup)
    assert sent == []

    monkeypatch.setattr(settings, "admin_notification_email", "one@example.com")
    monkeypatch.setattr(settings, "smtp_host", "")
    admin_notifications.notify_waitlist_signup(session, signup)
    assert sent == []


def test_feedback_notification_skips_when_disabled(monkeypatch, sent: list[tuple[Email, float]]):
    user = User(firebase_uid="uid-dis", display_name="Ana", email="ana@example.com")
    feedback = FeedbackSubmission(
        user_id=user.id,
        message="Hola",
        created_at=datetime(2026, 12, 16, 11, 5, tzinfo=UTC),
    )
    settings = get_settings()

    monkeypatch.setattr(settings, "admin_notification_email", "")
    admin_notifications.notify_feedback(feedback, user)
    assert sent == []

    monkeypatch.setattr(settings, "admin_notification_email", "admin@example.com")
    monkeypatch.setattr(settings, "smtp_host", "")
    admin_notifications.notify_feedback(feedback, user)
    assert sent == []


def test_waitlist_notification_swallows_unexpected_errors_and_rolls_back(
    session: Session, monkeypatch, sent: list[tuple[Email, float]]
):
    rolled_back = False

    def fake_get(*args, **kwargs):
        raise RuntimeError("db vanished")

    def fake_rollback():
        nonlocal rolled_back
        rolled_back = True

    monkeypatch.setattr(session, "get", fake_get)
    monkeypatch.setattr(session, "rollback", fake_rollback)

    signup = WaitlistSignup(
        email="ana@example.com",
        invite_token="inv-boom",
        created_at=datetime(2026, 12, 16, 11, 5, tzinfo=UTC),
    )

    admin_notifications.notify_waitlist_signup(session, signup)

    assert rolled_back is True
    assert sent == []


def test_waitlist_notification_guard_survives_a_real_rollback_on_a_dead_connection(
    session: Session, monkeypatch, sent: list[tuple[Email, float]]
):
    signup = WaitlistSignup(
        email="ana@example.com",
        invite_token="inv-dead-db",
        created_at=datetime(2026, 12, 16, 11, 5, tzinfo=UTC),
    )
    session.add(signup)
    session.commit()
    session.refresh(signup)

    real_rollback = session.rollback

    def fake_get(*args, **kwargs):
        raise RuntimeError("db vanished")

    def rollback_then_lose_connection():
        real_rollback()

        def dead_execute(*args, **kwargs):
            raise RuntimeError("connection lost")

        monkeypatch.setattr(session, "execute", dead_execute)

    monkeypatch.setattr(session, "get", fake_get)
    monkeypatch.setattr(session, "rollback", rollback_then_lose_connection)

    admin_notifications.notify_waitlist_signup(session, signup)

    assert sent == []


def test_feedback_notification_swallows_unexpected_errors(monkeypatch, sent):
    def boom(*args, **kwargs):
        raise RuntimeError("unexpected mailer failure")

    monkeypatch.setattr(mailer, "send", boom)
    user = User(firebase_uid="uid-err", display_name="Ana", email="ana@example.com")
    feedback = FeedbackSubmission(
        user_id=user.id,
        message="Hola",
        created_at=datetime(2026, 12, 16, 11, 5, tzinfo=UTC),
    )

    admin_notifications.notify_feedback(feedback, user)
