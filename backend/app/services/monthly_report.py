import logging
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta, tzinfo

from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, col, select

from app.core.config import get_settings
from app.db.models import List, ReportRun, User
from app.services import mailer
from app.services.client_day import parse_timezone
from app.services.feature_flags import is_enabled
from app.services.insights.data import local_month, month_bounds, shift_month
from app.services.insights.engine import SpendReport, compute_report
from app.services.list_archive import archived_at
from app.services.report_email import build_report_email
from app.services.report_opt_out import is_opted_out

logger = logging.getLogger(__name__)

FLAG = "monthly_report"
STUCK_AFTER = timedelta(hours=1)


def mailer_ready() -> bool:
    settings = get_settings()
    return (
        mailer.is_configured()
        and bool(settings.email_token_secret)
        and settings.frontend_url.startswith("https://")
    )


def deliver(report: SpendReport, lst: List, owner: User) -> None:
    if not mailer.send(build_report_email(report, lst, owner)):
        raise RuntimeError("email not sent")


@dataclass
class RunSummary:
    sent: list[str] = field(default_factory=list)
    failed: list[str] = field(default_factory=list)
    already_done: list[str] = field(default_factory=list)
    stuck: list[str] = field(default_factory=list)


def owner_timezone(owner: User) -> tzinfo:
    return (
        parse_timezone(owner.timezone)
        or parse_timezone(get_settings().report_default_timezone)
        or UTC
    )


def report_period(now: datetime, tz: tzinfo) -> str:
    return shift_month(local_month(now, tz), -1)


def run_monthly_reports(session: Session, now: datetime) -> RunSummary:
    summary = RunSummary()
    summary.stuck = _stuck_runs(session, now)
    if not mailer_ready():
        return summary
    rows = session.exec(select(List, User).join(User, col(List.owner_id) == User.id)).all()
    for lst, owner in rows:
        if not is_enabled(owner.id, FLAG, session):
            continue
        if is_opted_out(session, owner.id, lst.id):
            continue
        if archived_at(session, owner.id, lst.id) is not None:
            continue
        tz = owner_timezone(owner)
        period = report_period(now, tz)
        _, period_end = month_bounds(period, tz)
        if lst.created_at >= period_end:
            continue
        run = _claim(session, lst.id, period, tz, now)
        if run is None:
            summary.already_done.append(lst.id)
            continue
        _run_one(session, run, lst, owner, tz, summary)
    return summary


def _run_one(
    session: Session,
    run: ReportRun,
    lst: List,
    owner: User,
    tz: tzinfo,
    summary: RunSummary,
) -> None:
    try:
        report = compute_report(session, lst.id, run.period, tz)
        deliver(report, lst, owner)
    except Exception as exc:
        logger.exception("Monthly report failed for list %s, %s", lst.id, run.period)
        session.rollback()
        _finish(session, run, "failed", repr(exc))
        summary.failed.append(lst.id)
    else:
        _finish(session, run, "sent", None)
        summary.sent.append(lst.id)


def _claim(
    session: Session, list_id: str, period: str, tz: tzinfo, now: datetime
) -> ReportRun | None:
    existing = _find(session, list_id, period)
    if existing is None:
        run = ReportRun(
            list_id=list_id, period=period, timezone=str(tz), status="running", started_at=now
        )
        try:
            with session.begin_nested():
                session.add(run)
                session.flush()
        except IntegrityError:
            if _find(session, list_id, period) is None:
                raise
            return None
        session.commit()
        return run
    if existing.status != "failed":
        return None
    claimed = session.exec(
        update(ReportRun)
        .where(col(ReportRun.id) == existing.id, col(ReportRun.status) == "failed")
        .values(
            status="running",
            attempts=ReportRun.attempts + 1,
            started_at=now,
            error=None,
            finished_at=None,
        )
    )
    session.commit()
    if claimed.rowcount == 0:
        return None
    session.refresh(existing)
    return existing


def _stuck_runs(session: Session, now: datetime) -> list[str]:
    stuck = session.exec(
        select(ReportRun).where(
            ReportRun.status == "running", col(ReportRun.started_at) < now - STUCK_AFTER
        )
    ).all()
    for run in stuck:
        logger.error("Monthly report stuck: run %s (list %s, %s)", run.id, run.list_id, run.period)
    return [run.id for run in stuck]


def _find(session: Session, list_id: str, period: str) -> ReportRun | None:
    return session.exec(
        select(ReportRun).where(ReportRun.list_id == list_id, ReportRun.period == period)
    ).first()


def _finish(session: Session, run: ReportRun, status: str, error: str | None) -> None:
    run.status = status
    run.error = error
    run.finished_at = datetime.now(UTC)
    session.add(run)
    session.commit()
