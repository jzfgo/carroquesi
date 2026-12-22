import json
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Protocol

import httpx2
from google import genai
from google.genai import errors, types

from app.core.config import get_settings

NONE = "none"
TIMEOUT_MS = 90_000

PROMPT = (
    "Eres un clasificador de productos de supermercado español. "
    "Para cada producto (nombre y marca, tal como lo escribió alguien en su lista de la compra), "
    "elige la categoría que mejor lo describe, la más específica que encaje. "
    'Si ninguna encaja, responde "none". No inventes categorías. '
    "Devuelve un objeto por producto, con su índice i: el número que va delante del producto."
)

REFUSALS = {
    types.FinishReason.SAFETY,
    types.FinishReason.RECITATION,
    types.FinishReason.BLOCKLIST,
    types.FinishReason.PROHIBITED_CONTENT,
    types.FinishReason.SPII,
    types.FinishReason.MODEL_ARMOR,
}


class Unavailable(Exception):
    reason = "unavailable"


class BadAnswer(Exception):
    reason = "malformed"


class CutOff(BadAnswer):
    reason = "cut_off"


class Refused(Exception):
    reason = "blocked"


@dataclass(frozen=True)
class Product:
    name: str
    brand: str | None


class Classifier(Protocol):
    def classify(
        self, products: Sequence[Product], vocabulary: Sequence[tuple[str, str]]
    ) -> list[str | None]: ...


def _code(index: int) -> str:
    return f"c{index}"


def prompt(products: Sequence[Product], vocabulary: Sequence[tuple[str, str]]) -> str:
    table = "\n".join(f"{_code(k)}: {name}" for k, (_, name) in enumerate(vocabulary))
    lines = "\n".join(
        f"{i}. {p.name}" + (f" · {p.brand}" if p.brand else "") for i, p in enumerate(products)
    )
    return f"{PROMPT}\n\nCategorías (código: nombre):\n{table}\n\nProductos:\n{lines}"


def schema(vocabulary: Sequence[tuple[str, str]]) -> dict:
    return {
        "type": "ARRAY",
        "items": {
            "type": "OBJECT",
            "properties": {
                "i": {"type": "INTEGER"},
                "category": {
                    "type": "STRING",
                    "enum": [_code(k) for k in range(len(vocabulary))] + [NONE],
                },
            },
            "required": ["i", "category"],
        },
    }


def parse(text: str | None, count: int, vocabulary: Sequence[tuple[str, str]]) -> list[str | None]:
    try:
        answers = json.loads(text or "")
        by_index = {a["i"]: str(a["category"]) for a in answers}
    except (ValueError, TypeError, KeyError) as error:
        raise BadAnswer from error
    if any(type(i) is not int for i in by_index):
        raise BadAnswer
    if len(answers) != count or sorted(by_index) != list(range(count)):
        raise BadAnswer
    ids = {_code(k): id_ for k, (id_, _) in enumerate(vocabulary)}
    if any(code != NONE and code not in ids for code in by_index.values()):
        raise BadAnswer
    return [ids.get(by_index[i]) for i in range(count)]


def check(response: types.GenerateContentResponse) -> None:
    if response.prompt_feedback is not None and response.prompt_feedback.block_reason:
        raise Refused
    candidate = response.candidates[0] if response.candidates else None
    if candidate is None:
        raise BadAnswer
    if candidate.finish_reason in REFUSALS:
        raise Refused
    if candidate.finish_reason == types.FinishReason.MAX_TOKENS:
        raise CutOff


class GeminiClassifier:
    def __init__(self, model: str) -> None:
        self._model = model
        self._client = genai.Client(http_options=types.HttpOptions(timeout=TIMEOUT_MS))

    def classify(
        self, products: Sequence[Product], vocabulary: Sequence[tuple[str, str]]
    ) -> list[str | None]:
        try:
            response = self._client.models.generate_content(
                model=self._model,
                contents=prompt(products, vocabulary),
                config=types.GenerateContentConfig(
                    temperature=0,
                    response_mime_type="application/json",
                    response_schema=schema(vocabulary),
                ),
            )
        except errors.APIError as error:
            if error.code == 429 or error.code >= 500:
                raise Unavailable from error
            raise
        except httpx2.TransportError as error:
            raise Unavailable from error
        check(response)
        return parse(response.text, len(products), vocabulary)


def get_classifier() -> Classifier | None:
    model = get_settings().classify_model
    return GeminiClassifier(model) if model else None
