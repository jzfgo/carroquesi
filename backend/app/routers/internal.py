import hmac
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Header, HTTPException, status
from pydantic import BaseModel

from app.core.config import get_settings
from app.dependencies import CurrentSession
from app.services.monthly_report import run_monthly_reports

router = APIRouter(prefix="/internal", include_in_schema=False)


class MonthlyReportRun(BaseModel):
    sent: list[str]
    failed: list[str]
    already_done: list[str]
    stuck: list[str]


def _require_trigger_token(token: str | None) -> None:
    expected = get_settings().report_trigger_token
    if not expected:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    if token is None or not hmac.compare_digest(token.encode(), expected.encode()):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")


def trigger_monthly_reports(
    session: CurrentSession,
    x_trigger_token: Annotated[str | None, Header()] = None,
) -> MonthlyReportRun:
    _require_trigger_token(x_trigger_token)
    summary = run_monthly_reports(session, datetime.now(UTC))
    return MonthlyReportRun(
        sent=summary.sent,
        failed=summary.failed,
        already_done=summary.already_done,
        stuck=summary.stuck,
    )


router.post("/reports/monthly")(trigger_monthly_reports)
