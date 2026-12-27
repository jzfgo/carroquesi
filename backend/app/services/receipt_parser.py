import logging
import time as clock
from dataclasses import dataclass
from datetime import UTC, datetime, tzinfo
from typing import Any

from pydantic import BaseModel, ValidationError

from app.core.config import get_settings
from app.schemas.receipt import RECEIPT_NAME_MAX_LENGTH, ParsedLine
from app.schemas.stores import STORE_NAME_MAX_LENGTH
from app.services import ai
from app.services.receipt_storage import ALLOWED_CONTENT_TYPES

logger = logging.getLogger(__name__)

TIMEOUT_MS = 60_000
RETRIES = 2
FIRST_PAUSE_SECONDS = 0.5

READABLE_CONTENT_TYPES = ALLOWED_CONTENT_TYPES | {"image/heic", "image/heif"}

SCHEMA = {
    "type": "object",
    "properties": {
        "store": {"type": ["string", "null"]},
        "receipt_date": {"type": ["string", "null"]},
        "receipt_time": {"type": ["string", "null"]},
        "receipt_total": {"type": ["number", "null"]},
        "lines": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "name": {"type": "string"},
                    "price_type": {"type": "string", "enum": ["UNIT", "KILOGRAM", "MULTI"]},
                    "unit_price": {"type": "number"},
                    "quantity": {"type": ["number", "null"]},
                    "line_total": {"type": "number"},
                },
                "required": ["name", "price_type", "unit_price", "line_total"],
            },
        },
    },
    "required": ["lines"],
}

PROMPT = """\
Extract structured data from this Spanish grocery receipt.

RULES:
- store: the supermarket name (e.g. "Mercadona", "Carrefour"). Return null if not clearly \
visible. Do not infer from product names.
- receipt_date: purchase date as YYYY-MM-DD. Spanish receipts print the day first \
(DD/MM/YYYY, DD-MM-YYYY or DD.MM.YY), so "09-10-2026" is 9 October 2026. Return null if not \
clearly readable.
- receipt_time: purchase time as HH:MM in 24-hour form, exactly as printed on the receipt. \
Return null if not clearly readable. Do not infer or guess.
- receipt_total: final total charged. Return null if not clearly readable.
- lines: purchased product lines only. Omit any line where name or price is not clearly \
legible.
- Skip: subtotals, taxes, VAT, loyalty discounts, cashier info, store address, payment lines.
- A discount or promotion printed under a product (e.g. "PROMOCION -1,20", "DTO", "2a unidad \
-50%") is part of that product's line, never a line of its own: subtract it so line_total is \
the net amount actually charged for that product, and recalculate unit_price from the net \
(line_total / quantity for MULTI and KILOGRAM, line_total itself for UNIT). Only a \
receipt-level discount that belongs to no product line is skipped.
- price_type:
  - "UNIT": single item at fixed price. unit_price = shown price. line_total = unit_price.
  - "KILOGRAM": sold by weight. unit_price = price per kg. quantity = weight in kg. \
line_total = unit_price x quantity.
  - "MULTI": multiple units at combined price. unit_price = line_total divided by quantity. \
quantity = number of units.
- Normalise product names to Spanish title case.
- CRITICAL: If any value is unclear, partially obscured, or you are not fully confident, \
return null or omit the line. Do not guess. Accuracy over completeness."""


class _Answer(BaseModel):
    store: str | None = None
    receipt_date: str | None = None
    receipt_time: str | None = None
    receipt_total: float | None = None
    lines: list[ParsedLine]


@dataclass(frozen=True)
class ReadReceipt:
    store: str | None
    receipt_at: datetime | None
    receipt_total: float | None
    lines: list[ParsedLine]


def receipt_instant(day: str | None, time: str | None, tz: tzinfo) -> datetime | None:
    if not day:
        return None
    try:
        midnight = datetime.strptime(day, "%Y-%m-%d").replace(tzinfo=tz)
    except ValueError:
        return None
    try:
        printed = datetime.strptime(time or "", "%H:%M")
        local = midnight.replace(hour=printed.hour, minute=printed.minute)
    except ValueError:
        local = midnight
    try:
        return local.astimezone(UTC)
    except OverflowError:
        return None


def _pause(seconds: float) -> None:
    clock.sleep(seconds)


def _validated(answer: Any) -> _Answer:
    try:
        return _Answer.model_validate(answer)
    except ValidationError as error:
        raise ai.BadAnswer from error


def _ask(model: ai.Model, file: ai.Attachment) -> _Answer:
    attempt = 0
    while True:
        try:
            return _validated(model.ask(PROMPT, SCHEMA, file))
        except ai.AiError as error:
            retryable = isinstance(error, (ai.Unavailable, ai.BadAnswer)) and not isinstance(
                error, ai.TimedOut
            )
            if attempt == RETRIES or not retryable:
                logger.warning(
                    "receipt parse failed reason=%s attempts=%d", error.reason, attempt + 1
                )
                raise
        _pause(FIRST_PAUSE_SECONDS * 2**attempt)
        attempt += 1


def _usable_total(total: float | None) -> float | None:
    return None if total is None or total < 0 else total


def _usable_store(store: str | None) -> str | None:
    return None if store is None or len(store) > STORE_NAME_MAX_LENGTH else store


def _with_short_name(line: ParsedLine) -> ParsedLine:
    return line.model_copy(update={"name": line.name[:RECEIPT_NAME_MAX_LENGTH]})


def parse_receipt(model: ai.Model, file: ai.Attachment, tz: tzinfo) -> ReadReceipt:
    answer = _ask(model, file)
    return ReadReceipt(
        store=_usable_store(answer.store),
        receipt_at=receipt_instant(answer.receipt_date, answer.receipt_time, tz),
        receipt_total=_usable_total(answer.receipt_total),
        lines=[_with_short_name(line) for line in answer.lines],
    )


def get_receipt_model() -> ai.Model | None:
    name = get_settings().receipt_model
    return ai.Model(name, timeout_ms=TIMEOUT_MS) if name else None
