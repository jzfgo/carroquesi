from datetime import UTC, datetime
from typing import cast
from zoneinfo import ZoneInfo

import pytest

from app.core.config import get_settings
from app.services import ai, receipt_parser
from app.services.receipt_parser import (
    PROMPT,
    SCHEMA,
    get_receipt_model,
    parse_receipt,
    receipt_instant,
)

MADRID = ZoneInfo("Europe/Madrid")
TOKYO = ZoneInfo("Asia/Tokyo")
PHOTO = ai.Attachment(b"photo", "image/jpeg")
LINE = {"name": "Pan", "price_type": "UNIT", "unit_price": 1.2, "line_total": 1.2}
ANSWER = {
    "store": "Mercadona",
    "receipt_date": "2026-07-12",
    "receipt_time": "17:42",
    "receipt_total": 1.2,
    "lines": [LINE],
}


class _Model:
    def __init__(self, *outcomes):
        self.outcomes = list(outcomes)
        self.asked: list = []

    def ask(self, prompt, schema, attachment=None):
        self.asked.append((prompt, schema, attachment))
        outcome = self.outcomes.pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return outcome


@pytest.fixture(name="pauses", autouse=True)
def pauses_fixture(monkeypatch):
    pauses: list[float] = []
    monkeypatch.setattr(receipt_parser, "_pause", pauses.append)
    return pauses


def _parse(model: _Model):
    return parse_receipt(cast(ai.Model, model), PHOTO, TOKYO)


def test_a_receipt_is_read_in_one_question(pauses):
    model = _Model(ANSWER)

    parsed = _parse(model)

    assert model.asked == [(PROMPT, SCHEMA, PHOTO)]
    assert parsed.store == "Mercadona"
    assert parsed.receipt_at == datetime(2026, 7, 12, 8, 42, tzinfo=UTC)
    assert parsed.receipt_total == 1.2
    assert [line.name for line in parsed.lines] == ["Pan"]
    assert pauses == []


def test_a_receipt_with_nothing_legible_has_no_lines():
    parsed = _parse(_Model({"lines": []}))

    assert (parsed.store, parsed.receipt_at, parsed.receipt_total) == (None, None, None)
    assert parsed.lines == []


@pytest.mark.parametrize(("total", "kept"), [(-3.5, None), (0, 0), (0.5, 0.5)])
def test_a_negative_total_is_no_total(total, kept):
    assert _parse(_Model({**ANSWER, "receipt_total": total})).receipt_total == kept


@pytest.mark.parametrize(("store", "kept"), [("a" * 100, "a" * 100), ("a" * 101, None)])
def test_a_store_too_long_to_save_is_no_store(store, kept):
    assert _parse(_Model({**ANSWER, "store": store})).store == kept


def test_a_line_name_too_long_to_save_is_cut_and_the_line_stays():
    lines = [{**LINE, "name": "a" * 200}, {**LINE, "name": "b" * 201}]

    parsed = _parse(_Model({**ANSWER, "lines": lines}))

    assert [line.name for line in parsed.lines] == ["a" * 200, "b" * 200]
    assert [line.line_total for line in parsed.lines] == [1.2, 1.2]


@pytest.mark.parametrize(
    "failure", [ai.Unavailable(), ai.BadAnswer(), ai.CutOff(), {"lines": [{"name": "Pan"}]}, []]
)
def test_a_passing_failure_is_retried_with_backoff(pauses, failure):
    assert _parse(_Model(failure, failure, ANSWER)).store == "Mercadona"
    assert pauses == [0.5, 1.0]


def test_the_third_failure_is_final(caplog):
    model = _Model(*[ai.Unavailable()] * 3, ANSWER)

    with pytest.raises(ai.Unavailable):
        _parse(model)
    assert len(model.asked) == 3
    assert caplog.messages == ["receipt parse failed reason=unavailable attempts=3"]


@pytest.mark.parametrize("failure", [ai.TimedOut(), ai.Refused(), ai.Rejected()])
def test_a_timeout_or_a_verdict_is_not_retried(failure):
    model = _Model(failure, ANSWER)

    with pytest.raises(type(failure)):
        _parse(model)
    assert len(model.asked) == 1


@pytest.mark.parametrize(
    ("day", "time", "expected"),
    [
        ("2026-07-12", "23:30", "2026-07-12T21:30:00+00:00"),
        ("2026-01-12", "00:00", "2026-01-11T23:00:00+00:00"),
        ("2028-02-29", "23:59", "2028-02-29T22:59:00+00:00"),
        ("2026-07-12", None, "2026-07-11T22:00:00+00:00"),
        ("2026-07-12", "99:99", "2026-07-11T22:00:00+00:00"),
        ("2026-07-12", "-1:-5", "2026-07-11T22:00:00+00:00"),
        ("2062-10-30", None, "2062-10-29T23:00:00+00:00"),
    ],
)
def test_the_printed_time_degrades_to_midnight(day, time, expected):
    assert receipt_instant(day, time, MADRID) == datetime.fromisoformat(expected)


@pytest.mark.parametrize(
    "day",
    [
        None,
        "",
        "2026-01-32",
        "2026-13-01",
        "2026-02-29",
        "0000-01-01",
        "999999-01-01",
        "not-a-date",
    ],
)
def test_a_garbled_date_is_no_date(day):
    assert receipt_instant(day, "17:42", MADRID) is None


def test_a_date_with_no_utc_instant_is_no_date():
    assert receipt_instant("0001-01-01", None, TOKYO) is None


def test_a_client_with_no_zone_reads_utc():
    assert receipt_instant("2026-07-12", "17:42", UTC) == datetime(2026, 7, 12, 17, 42, tzinfo=UTC)


def test_no_model_name_turns_reading_off(monkeypatch):
    monkeypatch.setattr(get_settings(), "receipt_model", "")

    assert get_receipt_model() is None


def test_the_setting_names_the_model(monkeypatch):
    monkeypatch.setattr(get_settings(), "receipt_model", "some-model")
    monkeypatch.setattr(ai, "Model", lambda name, *, timeout_ms: (name, timeout_ms))

    assert get_receipt_model() == ("some-model", 60_000)
