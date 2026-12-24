from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, Protocol

from app.core.config import get_settings
from app.services import ai
from app.services.ai import BadAnswer

NONE = "none"
TIMEOUT_MS = 90_000

PROMPT = (
    "Eres un clasificador de productos de supermercado español. "
    "Para cada producto (nombre y marca, tal como lo escribió alguien en su lista de la compra), "
    "elige la categoría que mejor lo describe, la más específica que encaje. "
    'Si ninguna encaja, responde "none". No inventes categorías. '
    "Devuelve un objeto por producto, con su índice i: el número que va delante del producto."
)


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
        "type": "array",
        "items": {
            "type": "object",
            "properties": {
                "i": {"type": "integer"},
                "category": {
                    "type": "string",
                    "enum": [_code(k) for k in range(len(vocabulary))] + [NONE],
                },
            },
            "required": ["i", "category"],
        },
    }


def parse(answers: Any, count: int, vocabulary: Sequence[tuple[str, str]]) -> list[str | None]:
    try:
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


class AiClassifier:
    def __init__(self, model: ai.Model) -> None:
        self._model = model

    def classify(
        self, products: Sequence[Product], vocabulary: Sequence[tuple[str, str]]
    ) -> list[str | None]:
        answers = self._model.ask(prompt(products, vocabulary), schema(vocabulary))
        return parse(answers, len(products), vocabulary)


def get_classifier() -> Classifier | None:
    name = get_settings().classify_model
    return AiClassifier(ai.Model(name, timeout_ms=TIMEOUT_MS)) if name else None
