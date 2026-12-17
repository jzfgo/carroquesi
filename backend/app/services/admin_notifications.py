import html
import logging
from datetime import UTC, datetime, timedelta

from sqlmodel import Session, col, func, select

from app.core.config import get_settings
from app.db.models import FeedbackSubmission, List, ListInvite, User
from app.db.waitlist_models import WaitlistSignup
from app.services import mailer
from app.services.client_day import parse_timezone
from app.services.mailer import Email

logger = logging.getLogger(__name__)

NOTIFY_TIMEOUT_SECONDS = 5.0
WAITLIST_NOTIFY_WINDOW = timedelta(hours=1)
WAITLIST_NOTIFY_MAX = 10


def recipients() -> list[str]:
    raw = get_settings().admin_notification_email
    return [address for part in raw.split(",") if (address := part.strip())]


def _single_line(value: str) -> str:
    return " ".join(value.splitlines()).strip()


def _format_timestamp(dt: datetime) -> str:
    aware = dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt
    tz = parse_timezone(get_settings().report_default_timezone) or UTC
    return aware.astimezone(tz).strftime("%d/%m/%Y %H:%M %Z").strip()


def _format_user(user: User) -> str:
    name = (user.display_name or "").strip()
    return f"{name} ({user.email})" if name else user.email


def _invite_summary(session: Session, token: str) -> str:
    invite = session.get(ListInvite, token)
    if invite is None:
        return token
    lst = session.get(List, invite.list_id)
    inviter = session.get(User, invite.invited_by)
    parts: list[str] = []
    if lst is not None:
        parts.append(f"Lista «{lst.name}»")
    if inviter is not None:
        parts.append(f"invitado por {_format_user(inviter)}")
    return " · ".join(parts) if parts else token


def _render_text(title: str, rows: list[tuple[str, str]], message: str | None = None) -> str:
    lines = [title, ""]
    if message is not None:
        lines.extend([message, ""])
    for label, value in rows:
        lines.append(f"{label}: {value}")
    return "\n".join(lines)


def _render_html(title: str, rows: list[tuple[str, str]], message: str | None = None) -> str:
    safe_title = html.escape(title)
    message_block = ""
    if message is not None:
        safe_message = html.escape(message)
        message_block = (
            '<div style="margin:0 0 16px;padding:12px 14px;background:#f4f6fa;'
            'border-radius:8px;white-space:pre-wrap;font-size:15px;line-height:1.5;">'
            f"{safe_message}</div>"
        )
    row_html = "".join(
        "<tr>"
        '<td style="padding:4px 12px 4px 0;color:#6a6d7a;vertical-align:top;'
        f'white-space:nowrap;">{html.escape(label)}</td>'
        f'<td style="padding:4px 0;color:#15161b;">{html.escape(value)}</td>'
        "</tr>"
        for label, value in rows
    )
    return (
        '<!DOCTYPE html><html lang="es"><body style="margin:0;padding:20px;'
        "font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;"
        'color:#15161b;font-size:14px;line-height:1.45;">'
        f'<h2 style="margin:0 0 12px;font-size:17px;">{safe_title}</h2>'
        f"{message_block}"
        '<table role="presentation" cellpadding="0" cellspacing="0" border="0">'
        f"{row_html}</table></body></html>"
    )


def _send_to_admins(
    targets: list[str],
    subject: str,
    text: str,
    html_body: str,
    headers: dict[str, str] | None = None,
) -> None:
    clean_subject = _single_line(subject)
    clean_headers = headers or {}
    for target in targets:
        mailer.send(
            Email(
                to=target,
                subject=clean_subject,
                text=text,
                html=html_body,
                headers=clean_headers,
            ),
            timeout=NOTIFY_TIMEOUT_SECONDS,
        )


def _recent_signups(session: Session, *, before: datetime | None = None) -> int:
    since = datetime.now(UTC) - WAITLIST_NOTIFY_WINDOW
    query = (
        select(func.count())
        .select_from(WaitlistSignup)
        .where(col(WaitlistSignup.created_at) >= since)
    )
    if before is not None:
        query = query.where(col(WaitlistSignup.created_at) < before)
    return session.exec(query).one()


def _signups_with_token(session: Session, token: str) -> int:
    return session.exec(
        select(func.count()).select_from(WaitlistSignup).where(WaitlistSignup.invite_token == token)
    ).one()


def _send_pause_alert(targets: list[str]) -> None:
    title = "Avisos de la lista de espera en pausa"
    message = (
        f"Más de {WAITLIST_NOTIFY_MAX} altas en la última hora. "
        "No llegarán más avisos de altas hasta que baje el ritmo. "
        "Las altas se siguen guardando: revísalas en el panel de administración."
    )
    _send_to_admins(
        targets,
        subject=title,
        text=_render_text(title, [], message=message),
        html_body=_render_html(title, [], message=message),
    )


def notify_waitlist_signup(
    session: Session, signup: WaitlistSignup, *, invite_added: bool = False
) -> None:
    signup_id = signup.id
    try:
        targets = recipients()
        if not targets or not mailer.is_configured():
            return
        if invite_added and (
            signup.invite_token is None
            or session.get(ListInvite, signup.invite_token) is None
            or _signups_with_token(session, signup.invite_token) > 1
        ):
            return
        recent = _recent_signups(session)
        if recent > WAITLIST_NOTIFY_MAX:
            logger.warning(
                "Admin waitlist notification skipped for signup %s: %d signups in the last hour",
                signup_id,
                recent,
            )
            if (
                not invite_added
                and _recent_signups(session, before=signup.created_at) == WAITLIST_NOTIFY_MAX
            ):
                _send_pause_alert(targets)
            return
        if invite_added:
            title = "Invitación añadida en lista de espera"
            date_label = "Alta original"
        else:
            title = "Nueva alta en la lista de espera"
            date_label = "Fecha"
        subject = f"{title}: {_single_line(signup.email)}"
        rows = [
            ("Correo", signup.email),
            (date_label, _format_timestamp(signup.created_at)),
        ]
        if signup.invite_token:
            rows.append(("Invitación", _invite_summary(session, signup.invite_token)))
        _send_to_admins(
            targets,
            subject=subject,
            text=_render_text(title, rows),
            html_body=_render_html(title, rows),
        )
    except Exception:
        session.rollback()
        logger.exception("Admin waitlist notification failed for signup %s", signup_id)


def notify_feedback(feedback: FeedbackSubmission, user: User) -> None:
    try:
        targets = recipients()
        if not targets or not mailer.is_configured():
            return
        author = _single_line(user.display_name or "") or _single_line(user.email)
        title = f"Nuevo feedback de {author}"
        contact = _single_line(feedback.email) if feedback.email else ""
        headers = {"Reply-To": contact} if contact else {}
        rows = [
            ("Cuenta", _format_user(user)),
            ("Correo de contacto", contact or "No indicado"),
            ("Origen", feedback.source),
            ("Fecha", _format_timestamp(feedback.created_at)),
        ]
        if feedback.user_agent:
            rows.append(("Dispositivo", feedback.user_agent))
        _send_to_admins(
            targets,
            subject=title,
            text=_render_text(title, rows, message=feedback.message),
            html_body=_render_html(title, rows, message=feedback.message),
            headers=headers,
        )
    except Exception:
        logger.exception("Admin feedback notification failed for %s", feedback.id)
