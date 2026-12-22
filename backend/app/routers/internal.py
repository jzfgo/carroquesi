import hmac
import logging
import time
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, status
from pydantic import BaseModel

from app.core.config import get_settings
from app.dependencies import CurrentSession
from app.services.classifier import Classifier, get_classifier
from app.services.monthly_report import run_monthly_reports
from app.services.product_category import classify_with_ai, fill_from_openfoodfacts, run_deadline

router = APIRouter(prefix="/internal", include_in_schema=False)
logger = logging.getLogger(__name__)


class MonthlyReportRun(BaseModel):
    sent: list[str]
    failed: list[str]
    already_done: list[str]
    stuck: list[str]


class ClassifyRun(BaseModel):
    placed_from_ean: int
    placed_by_ai: int


def _require_trigger_token(token: str | None, expected: str) -> None:
    if not expected:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    if token is None or not hmac.compare_digest(token.encode(), expected.encode()):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")


def trigger_monthly_reports(
    session: CurrentSession,
    x_trigger_token: Annotated[str | None, Header()] = None,
) -> MonthlyReportRun:
    _require_trigger_token(x_trigger_token, get_settings().report_trigger_token)
    summary = run_monthly_reports(session, datetime.now(UTC))
    return MonthlyReportRun(
        sent=summary.sent,
        failed=summary.failed,
        already_done=summary.already_done,
        stuck=summary.stuck,
    )


router.post("/reports/monthly")(trigger_monthly_reports)


def require_classify_token(x_trigger_token: Annotated[str | None, Header()] = None) -> None:
    _require_trigger_token(x_trigger_token, get_settings().classify_trigger_token)


def trigger_classify_products(
    session: CurrentSession,
    classifier: Annotated[Classifier | None, Depends(get_classifier)],
) -> ClassifyRun:
    logger.info("classify run started")
    started = time.monotonic()
    deadline = run_deadline()
    placed_from_ean = fill_from_openfoodfacts(session).placed
    placed_by_ai = (
        classify_with_ai(session, classifier, deadline=deadline) if classifier is not None else 0
    )
    logger.info(
        "classify run done placed_from_ean=%d placed_by_ai=%d seconds=%d",
        placed_from_ean,
        placed_by_ai,
        round(time.monotonic() - started),
    )
    return ClassifyRun(placed_from_ean=placed_from_ean, placed_by_ai=placed_by_ai)


router.post("/products/classify", dependencies=[Depends(require_classify_token)])(
    trigger_classify_products
)
