import socket

import httpx2
import pytest
from google.genai import errors, types

from app.services import ai

SCHEMA = {"type": "object", "properties": {"n": {"type": "integer"}}}


def _response(
    text: str = '{"n": 1}',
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


@pytest.fixture(autouse=True)
def fresh_client():
    ai._client.cache_clear()
    yield
    ai._client.cache_clear()


class _Client:
    def __init__(self, outcome):
        self.models = self
        self.outcome = outcome
        self.kwargs: dict = {}

    def generate_content(self, **kwargs):
        self.kwargs = kwargs
        if isinstance(self.outcome, Exception):
            raise self.outcome
        return self.outcome


def _model(monkeypatch, outcome) -> tuple[ai.Model, _Client]:
    client = _Client(outcome)
    monkeypatch.setattr(ai.genai, "Client", lambda **_: client)
    return ai.Model("some-model", timeout_ms=1000), client


def test_a_question_carries_the_prompt_and_the_schema(monkeypatch):
    model, client = _model(monkeypatch, _response())

    assert model.ask("¿Cuántos?", SCHEMA) == {"n": 1}
    assert client.kwargs["model"] == "some-model"
    assert client.kwargs["contents"].role == "user"
    assert [part.text for part in client.kwargs["contents"].parts] == ["¿Cuántos?"]
    config = client.kwargs["config"]
    assert config.temperature == 0
    assert config.response_mime_type == "application/json"
    assert config.response_json_schema == SCHEMA


def test_a_decimal_is_read_as_is(monkeypatch):
    model, _ = _model(monkeypatch, _response('{"n": 1.15}'))

    assert model.ask("", SCHEMA) == {"n": 1.15}


def test_an_attachment_goes_before_the_prompt(monkeypatch):
    model, client = _model(monkeypatch, _response())

    model.ask("Lee", SCHEMA, ai.Attachment(b"bytes", "image/jpeg"))

    image, text = client.kwargs["contents"].parts
    assert (image.inline_data.data, image.inline_data.mime_type) == (b"bytes", "image/jpeg")
    assert text.text == "Lee"


def test_the_timeout_reaches_the_client(monkeypatch):
    built: list = []
    monkeypatch.setattr(
        ai.genai, "Client", lambda **kwargs: built.append(kwargs) or _Client(_response())
    )

    model = ai.Model("some-model", timeout_ms=1234)
    assert built == []

    model.ask("", SCHEMA)
    ai.Model("some-model", timeout_ms=1234).ask("", SCHEMA)
    assert [kwargs["http_options"].timeout for kwargs in built] == [1234]


@pytest.mark.parametrize("text", ["", "{not json", '{"n": NaN}', '{"n": Infinity}', '{"n": 1e999}'])
def test_text_that_is_not_strict_json_is_a_bad_answer(monkeypatch, text):
    model, _ = _model(monkeypatch, _response(text))

    with pytest.raises(ai.BadAnswer):
        model.ask("", SCHEMA)


@pytest.mark.parametrize(
    ("response", "expected"),
    [
        (_response(blocked=types.BlockedReason.SAFETY), ai.Refused),
        (_response(finish=types.FinishReason.MAX_TOKENS), ai.CutOff),
        (_response(candidates=False), ai.BadAnswer),
        *((_response(finish=finish), ai.Refused) for finish in sorted(ai.REFUSALS, key=str)),
    ],
)
def test_an_unfinished_answer_is_an_error(monkeypatch, response, expected):
    model, _ = _model(monkeypatch, response)

    with pytest.raises(expected):
        model.ask("", SCHEMA)


@pytest.mark.parametrize(
    ("error", "expected"),
    [
        (errors.APIError(429, {}), ai.Unavailable),
        (errors.APIError(500, {}), ai.Unavailable),
        (errors.APIError(503, {}), ai.Unavailable),
        (errors.APIError(400, {}), ai.Rejected),
        (errors.APIError(403, {}), ai.Rejected),
        (httpx2.ConnectError("down"), ai.Unavailable),
        (httpx2.ReadTimeout("slow"), ai.TimedOut),
    ],
)
def test_a_failed_call_becomes_an_error_of_ours(monkeypatch, error, expected):
    model, _ = _model(monkeypatch, error)

    with pytest.raises(ai.AiError) as raised:
        model.ask("", SCHEMA)

    assert type(raised.value) is expected


@pytest.mark.parametrize(
    ("listening", "expected"),
    [(False, ai.Unavailable), (True, ai.TimedOut)],
    ids=["dead", "silent"],
)
def test_the_real_client_reports_a_dead_server(monkeypatch, listening, expected):
    monkeypatch.setenv("GOOGLE_GENAI_USE_VERTEXAI", "false")
    monkeypatch.setenv("GOOGLE_API_KEY", "test")
    with socket.socket() as server:
        server.bind(("127.0.0.1", 0))
        if listening:
            server.listen()
        monkeypatch.setenv("GOOGLE_GEMINI_BASE_URL", f"http://127.0.0.1:{server.getsockname()[1]}")

        with pytest.raises(ai.AiError) as raised:
            ai.Model("some-model", timeout_ms=200).ask("", SCHEMA)

    assert type(raised.value) is expected
