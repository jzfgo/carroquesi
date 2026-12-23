from typing import cast

import pytest

from app.core.config import get_settings
from app.services import ai
from app.services.ai import BadAnswer
from app.services.classifier import (
    AiClassifier,
    Product,
    get_classifier,
    parse,
    prompt,
    schema,
)

VOCABULARY = [("en:breads", "Panes"), ("en:milks", "Leches")]


def _answer(*pairs: tuple[int, str]) -> list[dict]:
    return [{"i": i, "category": code} for i, code in pairs]


def test_the_prompt_lists_codes_then_products():
    text = prompt([Product("Pan", "Bimbo"), Product("Leche", None)], VOCABULARY)

    assert text.endswith(
        "Categorías (código: nombre):\nc0: Panes\nc1: Leches\n\nProductos:\n0. Pan · Bimbo\n1. Leche"
    )


def test_the_schema_asks_for_an_index_and_a_code_or_none_per_product():
    assert schema(VOCABULARY) == {
        "type": "array",
        "items": {
            "type": "object",
            "properties": {
                "i": {"type": "integer"},
                "category": {"type": "string", "enum": ["c0", "c1", "none"]},
            },
            "required": ["i", "category"],
        },
    }


def test_an_answer_maps_codes_back_to_ids_in_product_order():
    answers = _answer((1, "none"), (0, "c1"), (2, "c0"))

    assert parse(answers, 3, VOCABULARY) == ["en:milks", None, "en:breads"]


@pytest.mark.parametrize(
    "answers",
    [
        None,
        "",
        {"i": 0},
        [{"i": 0}],
        [{"i": "x", "category": "c0"}],
        [{"i": 0, "category": "c0"}, {"i": 1.0, "category": "c1"}],
        [{"i": 0, "category": "c0"}, {"i": True, "category": "c1"}],
        _answer((0, "c0")),
        _answer((0, "c0"), (0, "c1")),
        _answer((0, "c0"), (2, "c1")),
        _answer((0, "c0"), (1, "c9")),
        _answer((0, "c0"), (1, "c1"), (2, "c1")),
    ],
)
def test_a_malformed_answer_is_refused(answers):
    with pytest.raises(BadAnswer):
        parse(answers, 2, VOCABULARY)


class _Model:
    def __init__(self, answers):
        self.answers = answers
        self.asked: list = []

    def ask(self, prompt, schema, attachment=None):
        self.asked.append((prompt, schema, attachment))
        return self.answers


def test_the_classifier_asks_the_model_and_maps_its_answer():
    model = _Model(_answer((0, "c1")))
    products = [Product("Leche", None)]

    assert AiClassifier(cast(ai.Model, model)).classify(products, VOCABULARY) == ["en:milks"]
    assert model.asked == [(prompt(products, VOCABULARY), schema(VOCABULARY), None)]


def test_no_model_means_no_classifier(monkeypatch):
    monkeypatch.setattr(get_settings(), "classify_model", "")

    assert get_classifier() is None


def test_a_model_gives_a_classifier_of_that_model(monkeypatch):
    built: list = []
    model = _Model(_answer((0, "c0")))
    monkeypatch.setattr(get_settings(), "classify_model", "some-model")
    monkeypatch.setattr(
        ai, "Model", lambda name, *, timeout_ms: built.append((name, timeout_ms)) or model
    )

    classifier = get_classifier()

    assert classifier is not None
    assert classifier.classify([Product("Pan", None)], VOCABULARY) == ["en:breads"]
    assert built == [("some-model", 90_000)]
