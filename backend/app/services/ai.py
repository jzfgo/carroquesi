import json
import math
from collections.abc import Mapping
from dataclasses import dataclass
from functools import lru_cache
from typing import Any

import httpx2
from google import genai
from google.genai import errors, types

REFUSALS = {
    types.FinishReason.SAFETY,
    types.FinishReason.RECITATION,
    types.FinishReason.BLOCKLIST,
    types.FinishReason.PROHIBITED_CONTENT,
    types.FinishReason.SPII,
    types.FinishReason.MODEL_ARMOR,
}


class AiError(Exception):
    reason = "error"


class Unavailable(AiError):
    reason = "unavailable"


class TimedOut(Unavailable):
    reason = "timeout"


class BadAnswer(AiError):
    reason = "malformed"


class CutOff(BadAnswer):
    reason = "cut_off"


class Refused(AiError):
    reason = "blocked"


class Rejected(AiError):
    reason = "rejected"


@dataclass(frozen=True)
class Attachment:
    data: bytes
    content_type: str


def _check(response: types.GenerateContentResponse) -> None:
    if response.prompt_feedback is not None and response.prompt_feedback.block_reason:
        raise Refused
    candidate = response.candidates[0] if response.candidates else None
    if candidate is None:
        raise BadAnswer
    if candidate.finish_reason in REFUSALS:
        raise Refused
    if candidate.finish_reason == types.FinishReason.MAX_TOKENS:
        raise CutOff


def _refuse_constant(name: str) -> None:
    raise ValueError(name)


def _finite(raw: str) -> float:
    value = float(raw)
    if math.isinf(value):
        raise ValueError(raw)
    return value


def _decode(text: str | None) -> Any:
    try:
        return json.loads(text or "", parse_constant=_refuse_constant, parse_float=_finite)
    except ValueError as error:
        raise BadAnswer from error


@lru_cache
def _client(timeout_ms: int) -> genai.Client:
    return genai.Client(http_options=types.HttpOptions(timeout=timeout_ms))


class Model:
    def __init__(self, name: str, *, timeout_ms: int) -> None:
        self._name = name
        self._timeout_ms = timeout_ms

    def ask(
        self, prompt: str, schema: Mapping[str, Any], attachment: Attachment | None = None
    ) -> Any:
        parts = [types.Part.from_text(text=prompt)]
        if attachment is not None:
            parts.insert(
                0,
                types.Part.from_bytes(data=attachment.data, mime_type=attachment.content_type),
            )
        try:
            response = _client(self._timeout_ms).models.generate_content(
                model=self._name,
                contents=types.Content(role="user", parts=parts),
                config=types.GenerateContentConfig(
                    temperature=0,
                    response_mime_type="application/json",
                    response_json_schema=dict(schema),
                ),
            )
        except errors.APIError as error:
            if error.code == 429 or error.code >= 500:
                raise Unavailable from error
            raise Rejected from error
        except httpx2.TimeoutException as error:
            raise TimedOut from error
        except httpx2.TransportError as error:
            raise Unavailable from error
        _check(response)
        return _decode(response.text)
