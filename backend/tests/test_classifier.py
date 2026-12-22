import json
import socket

import httpx2
import pytest
from google.genai import errors, types

from app.core.config import get_settings
from app.services import classifier
from app.services.classifier import (
    BadAnswer,
    CutOff,
    GeminiClassifier,
    Product,
    Refused,
    Unavailable,
    check,
    get_classifier,
    parse,
    prompt,
    schema,
)

VOCABULARY = [("en:breads", "Panes"), ("en:milks", "Leches")]


def _answer(*pairs: tuple[int, str]) -> str:
    return json.dumps([{"i": i, "category": code} for i, code in pairs])


def _response(
    text: str = "[]",
    finish: types.FinishReason | None = types.FinishReason.STOP,
    blocked: types.BlockedReason | None = None,
    candidates: bool = True,
) -> types.GenerateContentResponse:
    return types.GenerateContentResponse(
        candidates=[
            types.Candidate(
                content=types.Content(role="model", parts=[types.Part(text=text)]),
                finish_reason=finish,
            )
        ]
        if candidates
        else [],
        prompt_feedback=types.GenerateContentResponsePromptFeedback(block_reason=blocked)
        if blocked
        else None,
    )


def test_the_prompt_lists_codes_then_products():
    text = prompt([Product("Pan", "Bimbo"), Product("Leche", None)], VOCABULARY)

    assert text.endswith(
        "Categorías (código: nombre):\nc0: Panes\nc1: Leches\n\nProductos:\n0. Pan · Bimbo\n1. Leche"
    )


def test_the_schema_asks_for_an_index_and_a_code_or_none_per_product():
    assert schema(VOCABULARY) == {
        "type": "ARRAY",
        "items": {
            "type": "OBJECT",
            "properties": {
                "i": {"type": "INTEGER"},
                "category": {"type": "STRING", "enum": ["c0", "c1", "none"]},
            },
            "required": ["i", "category"],
        },
    }


def test_an_answer_maps_codes_back_to_ids_in_product_order():
    text = _answer((1, "none"), (0, "c1"), (2, "c0"))

    assert parse(text, 3, VOCABULARY) == ["en:milks", None, "en:breads"]


@pytest.mark.parametrize(
    "text",
    [
        None,
        "",
        "{not json",
        '{"i": 0}',
        '[{"i": 0}]',
        '[{"i": "x", "category": "c0"}]',
        '[{"i": 0, "category": "c0"}, {"i": 1.0, "category": "c1"}]',
        '[{"i": 0, "category": "c0"}, {"i": true, "category": "c1"}]',
        _answer((0, "c0")),
        _answer((0, "c0"), (0, "c1")),
        _answer((0, "c0"), (2, "c1")),
        _answer((0, "c0"), (1, "c9")),
        _answer((0, "c0"), (1, "c1"), (2, "c1")),
    ],
)
def test_a_malformed_answer_is_refused(text):
    with pytest.raises(BadAnswer):
        parse(text, 2, VOCABULARY)


def test_a_finished_answer_passes():
    check(_response())


def test_a_blocked_prompt_is_a_refusal():
    with pytest.raises(Refused):
        check(_response(blocked=types.BlockedReason.SAFETY))


@pytest.mark.parametrize("finish", sorted(classifier.REFUSALS, key=str))
def test_a_safety_finish_is_a_refusal(finish):
    with pytest.raises(Refused):
        check(_response(finish=finish))


def test_a_cut_answer_is_cut_off():
    with pytest.raises(CutOff):
        check(_response(finish=types.FinishReason.MAX_TOKENS))


def test_no_candidate_is_a_bad_answer():
    with pytest.raises(BadAnswer):
        check(_response(candidates=False))


class _Models:
    def __init__(self, outcome):
        self.outcome = outcome
        self.kwargs: dict = {}

    def generate_content(self, **kwargs):
        self.kwargs = kwargs
        if isinstance(self.outcome, Exception):
            raise self.outcome
        return self.outcome


class _Client:
    def __init__(self, outcome):
        self.models = _Models(outcome)


def _gemini(monkeypatch, outcome) -> tuple[GeminiClassifier, _Models]:
    client = _Client(outcome)
    monkeypatch.setattr(classifier.genai, "Client", lambda **_: client)
    return GeminiClassifier("gemini-test"), client.models


def test_gemini_sends_the_prompt_and_schema(monkeypatch):
    gemini, models = _gemini(monkeypatch, _response(_answer((0, "c1"))))

    assert gemini.classify([Product("Leche", None)], VOCABULARY) == ["en:milks"]
    assert models.kwargs["model"] == "gemini-test"
    assert models.kwargs["contents"] == prompt([Product("Leche", None)], VOCABULARY)
    config = models.kwargs["config"]
    assert config.temperature == 0
    assert config.response_mime_type == "application/json"
    assert config.response_schema == schema(VOCABULARY)


def test_gemini_calls_time_out(monkeypatch):
    built: dict = {}

    def client(**kwargs):
        built.update(kwargs)
        return _Client(_response(_answer((0, "c0"))))

    monkeypatch.setattr(classifier.genai, "Client", client)
    GeminiClassifier("gemini-test")

    assert built["http_options"].timeout == 90_000


def test_gemini_checks_the_answer(monkeypatch):
    gemini, _ = _gemini(monkeypatch, _response(finish=types.FinishReason.MAX_TOKENS))

    with pytest.raises(CutOff):
        gemini.classify([Product("Leche", None)], VOCABULARY)


@pytest.mark.parametrize("code", [429, 500, 503])
def test_a_busy_or_failing_service_is_unavailable(monkeypatch, code):
    gemini, _ = _gemini(monkeypatch, errors.APIError(code, {}))

    with pytest.raises(Unavailable):
        gemini.classify([Product("Leche", None)], VOCABULARY)


@pytest.mark.parametrize("error", [httpx2.ConnectError("down"), httpx2.ReadTimeout("slow")])
def test_a_lost_connection_or_a_timeout_is_unavailable(monkeypatch, error):
    gemini, _ = _gemini(monkeypatch, error)

    with pytest.raises(Unavailable):
        gemini.classify([Product("Leche", None)], VOCABULARY)


@pytest.mark.parametrize("listening", [False, True], ids=["refused", "silent"])
def test_the_real_client_reports_a_dead_server_as_unavailable(monkeypatch, listening):
    monkeypatch.setattr(classifier, "TIMEOUT_MS", 200)
    monkeypatch.setenv("GOOGLE_GENAI_USE_VERTEXAI", "false")
    monkeypatch.setenv("GOOGLE_API_KEY", "test")
    with socket.socket() as server:
        server.bind(("127.0.0.1", 0))
        if listening:
            server.listen()
        monkeypatch.setenv("GOOGLE_GEMINI_BASE_URL", f"http://127.0.0.1:{server.getsockname()[1]}")

        with pytest.raises(Unavailable) as raised:
            GeminiClassifier("gemini-test").classify([Product("Leche", None)], VOCABULARY)

    assert isinstance(raised.value.__cause__, httpx2.TransportError)


def test_a_rejected_request_is_not_retried_as_unavailable(monkeypatch):
    gemini, _ = _gemini(monkeypatch, errors.APIError(400, {}))

    with pytest.raises(errors.APIError):
        gemini.classify([Product("Leche", None)], VOCABULARY)


def test_no_model_means_no_classifier(monkeypatch):
    monkeypatch.setattr(get_settings(), "classify_model", "")

    assert get_classifier() is None


def test_a_model_gives_a_gemini_classifier_of_that_model(monkeypatch):
    monkeypatch.setattr(get_settings(), "classify_model", "gemini-test")
    client = _Client(_response(_answer((0, "c0"))))
    monkeypatch.setattr(classifier.genai, "Client", lambda **_: client)

    gemini = get_classifier()

    assert isinstance(gemini, GeminiClassifier)
    gemini.classify([Product("Pan", None)], VOCABULARY)
    assert client.models.kwargs["model"] == "gemini-test"
