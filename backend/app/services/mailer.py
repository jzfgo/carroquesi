import logging
import smtplib
import ssl
from dataclasses import dataclass, field
from email.message import EmailMessage
from email.utils import make_msgid

from app.core.config import get_settings

logger = logging.getLogger(__name__)

TIMEOUT_SECONDS = 15
IMPLICIT_TLS_PORT = 465


@dataclass(frozen=True)
class Email:
    to: str
    subject: str
    text: str
    html: str
    headers: dict[str, str] = field(default_factory=dict)


def is_configured() -> bool:
    settings = get_settings()
    return bool(settings.smtp_host and settings.email_from)


def send(email: Email, *, timeout: float = TIMEOUT_SECONDS) -> bool:
    if not is_configured():
        logger.warning("Email not sent: SMTP is not configured")
        return False
    try:
        _deliver(_build(email), timeout=timeout)
    except smtplib.SMTPException, OSError, ValueError:
        logger.exception("Email failed: %s", email.subject)
        return False
    return True


def _build(email: Email) -> EmailMessage:
    settings = get_settings()
    msg = EmailMessage()
    msg["From"] = settings.email_from
    subject = email.subject
    redirect = settings.email_redirect_to
    if redirect:
        msg["To"] = redirect
        msg["X-Original-To"] = email.to
        subject = f"[{email.to}] {subject}"
    else:
        msg["To"] = email.to
    msg["Subject"] = subject
    msg["Message-ID"] = make_msgid()
    for name, value in email.headers.items():
        msg[name] = value
    msg.set_content(email.text)
    msg.add_alternative(email.html, subtype="html")
    return msg


def _deliver(msg: EmailMessage, *, timeout: float = TIMEOUT_SECONDS) -> None:
    settings = get_settings()
    context = ssl.create_default_context()
    if settings.smtp_port == IMPLICIT_TLS_PORT:
        server: smtplib.SMTP = smtplib.SMTP_SSL(
            settings.smtp_host, settings.smtp_port, timeout=timeout, context=context
        )
    else:
        server = smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=timeout)
    try:
        server.ehlo()
        encrypted = settings.smtp_port == IMPLICIT_TLS_PORT
        if not encrypted and server.has_extn("starttls"):
            server.starttls(context=context)
            server.ehlo()
            encrypted = True
        if settings.smtp_user:
            if not encrypted:
                raise smtplib.SMTPNotSupportedError("no TLS: refusing to send the password")
            server.login(settings.smtp_user, settings.smtp_password)
        server.send_message(msg)
    finally:
        _close(server)


def _close(server: smtplib.SMTP) -> None:
    try:
        server.quit()
    except smtplib.SMTPException, OSError:
        server.close()
