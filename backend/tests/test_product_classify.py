import logging
from collections.abc import Callable, Sequence

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.core.config import get_settings
from app.db.models import Category, ListItem, ListProduct, User, UserFeature
from app.db.session import get_session
from app.routers import internal
from app.services import classifier as classifier_module
from app.services import product_category
from app.services.classifier import (
    BadAnswer,
    CutOff,
    Product,
    Refused,
    Unavailable,
    get_classifier,
)
from app.services.product_category import FLAG, classify_with_ai

MILKS = "en:milks"
BREADS = "en:breads"


@pytest.fixture(autouse=True)
def vocabulary(session: Session):
    session.add_all(
        [
            Category(id=MILKS, name_es="Leches", taxonomy="food"),
            Category(id=BREADS, name_es="Panes", taxonomy="food"),
        ]
    )
    session.commit()


@pytest.fixture(autouse=True)
def no_sleep(monkeypatch):
    slept: list[float] = []
    monkeypatch.setattr(product_category, "_sleep", slept.append)
    return slept


type Reply = list[str | None] | Exception


def _all_milks(products: Sequence[Product]) -> Reply:
    return [MILKS] * len(products)


class FakeClassifier:
    def __init__(self, answer: Callable[[Sequence[Product]], Reply] | None = None) -> None:
        self.calls: list[list[Product]] = []
        self.vocabularies: list[list[tuple[str, str]]] = []
        self._answer = answer or _all_milks

    def classify(
        self, products: Sequence[Product], vocabulary: Sequence[tuple[str, str]]
    ) -> list[str | None]:
        self.calls.append(list(products))
        self.vocabularies.append(list(vocabulary))
        reply = self._answer(products)
        if isinstance(reply, Exception):
            raise reply
        return reply


def _consent(session: Session, user: User, *, flag: bool = True, consent: str = "granted"):
    user.classify_consent = consent
    session.add(user)
    if flag:
        session.add(UserFeature(user_id=user.id, feature=FLAG, enabled=True, granted_by="admin"))
    session.commit()


def _list(client: TestClient, name: str = "Casa") -> str:
    return client.post("/lists", json={"name": name}).json()["id"]


def _add(client: TestClient, list_id: str, name: str, **fields) -> dict:
    return client.post(f"/lists/{list_id}/items", json={"name": name, **fields}).json()


def _rows(session: Session) -> dict[tuple[str, str, str], tuple[str, str]]:
    session.expire_all()
    return {
        (row.list_id, row.name_folded, row.brand_folded): (row.category, row.category_source)
        for row in session.exec(select(ListProduct)).all()
    }


def _store(session: Session, list_id: str, name: str, category: str, source: str) -> None:
    session.add(
        ListProduct(
            list_id=list_id,
            name_folded=name,
            brand_folded="",
            category=category,
            category_source=source,
        )
    )
    session.commit()


def _names(classifier: FakeClassifier) -> list[list[str]]:
    return [[p.name for p in call] for call in classifier.calls]


def test_a_consenting_owners_products_are_placed_as_ai(
    client: TestClient, session: Session, user: User
):
    _consent(session, user)
    list_id = _list(client)
    _add(client, list_id, "Leche")
    _add(client, list_id, "Pan", brand="Bimbo")
    classifier = FakeClassifier(lambda products: [BREADS, MILKS])

    placed = classify_with_ai(session, classifier)

    assert placed == 2
    assert _rows(session) == {
        (list_id, "leche", ""): (MILKS, "ai"),
        (list_id, "pan", "bimbo"): (BREADS, "ai"),
    }
    assert classifier.calls == [[Product("Pan", "Bimbo"), Product("Leche", None)]]
    assert classifier.vocabularies == [[(BREADS, "Panes"), (MILKS, "Leches")]]


@pytest.mark.parametrize(
    ("flag", "consent"),
    [(False, "granted"), (True, "declined"), (False, "declined")],
)
def test_nothing_is_sent_without_the_flag_and_the_consent(
    client: TestClient, session: Session, user: User, flag: bool, consent: str
):
    _consent(session, user, flag=flag, consent=consent)
    _add(client, _list(client), "Leche")
    classifier = FakeClassifier()

    assert classify_with_ai(session, classifier) == 0
    assert classifier.calls == []
    assert _rows(session) == {}


def test_a_flag_turned_off_stops_the_list(client: TestClient, session: Session, user: User):
    _consent(session, user, flag=False)
    session.add(UserFeature(user_id=user.id, feature=FLAG, enabled=False, granted_by="admin"))
    session.commit()
    _add(client, _list(client), "Leche")
    classifier = FakeClassifier()

    classify_with_ai(session, classifier)

    assert classifier.calls == []


def test_a_members_consent_does_not_open_someone_elses_list(
    client: TestClient,
    other_client: TestClient,
    session: Session,
    user: User,
    other_user: User,
):
    _consent(session, user)
    theirs = _list(other_client, "Suya")
    _add(other_client, theirs, "Leche")
    mine = _list(client)
    _add(client, mine, "Pan")
    classifier = FakeClassifier()

    classify_with_ai(session, classifier)

    assert _names(classifier) == [["Pan"]]


def test_the_owner_consents_for_products_other_members_added(
    client: TestClient, session: Session, user: User, other_user: User
):
    _consent(session, user)
    list_id = _list(client)
    session.add(ListItem(list_id=list_id, name="Leche", added_by=other_user.id))
    session.commit()
    classifier = FakeClassifier()

    classify_with_ai(session, classifier)

    assert _names(classifier) == [["Leche"]]


def test_products_with_a_category_are_not_sent(client: TestClient, session: Session, user: User):
    _consent(session, user)
    list_id = _list(client)
    for name in ("Leche", "Pan", "Agua", "Sal", "Arroz"):
        _add(client, list_id, name)
    _store(session, list_id, "leche", MILKS, "typed")
    _store(session, list_id, "pan", BREADS, "off")
    _store(session, list_id, "agua", MILKS, "ai")
    _store(session, list_id, "sal", "en:gone", "typed")
    classifier = FakeClassifier(lambda products: [None] * len(products))

    classify_with_ai(session, classifier)

    assert sorted(_names(classifier)[0]) == ["Arroz", "Sal"]


def test_a_category_out_of_the_vocabulary_is_replaced(
    client: TestClient, session: Session, user: User
):
    _consent(session, user)
    list_id = _list(client)
    _add(client, list_id, "Sal")
    _store(session, list_id, "sal", "en:gone", "typed")

    classify_with_ai(session, FakeClassifier())

    assert _rows(session) == {(list_id, "sal", ""): (MILKS, "ai")}


def test_each_product_is_sent_once_with_its_latest_spelling(
    client: TestClient, session: Session, user: User
):
    _consent(session, user)
    list_id = _list(client)
    first = _add(client, list_id, "leche")
    client.patch(f"/lists/{list_id}/items/{first['id']}", json={"purchased": True})
    _add(client, list_id, "Leche")
    classifier = FakeClassifier()

    classify_with_ai(session, classifier)

    assert _names(classifier) == [["Leche"]]


@pytest.mark.parametrize("source", ["typed", "off"])
def test_a_category_stored_while_the_batch_runs_is_kept(
    client: TestClient, session: Session, user: User, source: str
):
    _consent(session, user)
    list_id = _list(client)
    _add(client, list_id, "Leche")

    def meanwhile(products):
        _store(session, list_id, "leche", BREADS, source)
        return [MILKS]

    assert classify_with_ai(session, FakeClassifier(meanwhile)) == 0
    assert _rows(session) == {(list_id, "leche", ""): (BREADS, source)}


def test_an_ai_guess_stored_while_the_batch_runs_is_replaced(
    client: TestClient, session: Session, user: User
):
    _consent(session, user)
    list_id = _list(client)
    _add(client, list_id, "Leche")

    def meanwhile(products):
        _store(session, list_id, "leche", BREADS, "ai")
        return [MILKS]

    assert classify_with_ai(session, FakeClassifier(meanwhile)) == 1
    assert _rows(session) == {(list_id, "leche", ""): (MILKS, "ai")}


def test_none_writes_nothing(client: TestClient, session: Session, user: User):
    _consent(session, user)
    _add(client, _list(client), "Cosa")

    assert classify_with_ai(session, FakeClassifier(lambda products: [None])) == 0
    assert _rows(session) == {}


def test_products_go_in_batches_of_a_hundred(client: TestClient, session: Session, user: User):
    _consent(session, user)
    list_id = _list(client)
    session.add_all(
        [ListItem(list_id=list_id, name=f"Producto {n}", added_by=user.id) for n in range(101)]
    )
    session.commit()
    classifier = FakeClassifier()

    assert classify_with_ai(session, classifier) == 101
    assert [len(call) for call in classifier.calls] == [100, 1]


def test_each_list_is_its_own_batch(client: TestClient, session: Session, user: User):
    _consent(session, user)
    first, second = _list(client, "Una"), _list(client, "Otra")
    _add(client, first, "Leche")
    _add(client, second, "Pan")
    classifier = FakeClassifier()

    assert classify_with_ai(session, classifier) == 2
    assert sorted(_names(classifier)) == [["Leche"], ["Pan"]]


@pytest.mark.parametrize("error", [Unavailable, BadAnswer, CutOff])
def test_a_transient_failure_is_retried_twice(
    client: TestClient, session: Session, user: User, no_sleep, error
):
    _consent(session, user)
    _add(client, _list(client), "Leche")
    replies: list[Reply] = [error(), error(), [MILKS]]
    classifier = FakeClassifier(lambda products: replies.pop(0))

    assert classify_with_ai(session, classifier) == 1
    assert len(classifier.calls) == 3
    assert no_sleep == [2, 4]


def test_an_unavailable_service_stops_the_run_and_keeps_earlier_batches(
    client: TestClient, session: Session, user: User
):
    _consent(session, user)
    list_id = _list(client)
    session.add_all(
        [ListItem(list_id=list_id, name=f"Producto {n:03}", added_by=user.id) for n in range(101)]
    )
    session.commit()

    def answer(products):
        return [MILKS] * len(products) if len(products) == 100 else Unavailable()

    classifier = FakeClassifier(answer)

    assert classify_with_ai(session, classifier) == 100
    assert len(_rows(session)) == 100
    assert [len(call) for call in classifier.calls] == [100, 1, 1, 1]


def test_an_unavailable_service_skips_the_other_lists(
    client: TestClient, session: Session, user: User
):
    _consent(session, user)
    _add(client, _list(client, "Una"), "Leche")
    _add(client, _list(client, "Otra"), "Pan")
    classifier = FakeClassifier(lambda products: Unavailable())

    assert classify_with_ai(session, classifier) == 0
    assert len(classifier.calls) == 3


@pytest.mark.parametrize("error", [BadAnswer, CutOff])
def test_a_bad_answer_splits_the_batch_down_to_one_product(
    client: TestClient, session: Session, user: User, error
):
    _consent(session, user)
    list_id = _list(client)
    for name in ("Uno", "Dos", "Tres", "Malo"):
        _add(client, list_id, name)

    def answer(products):
        if any(p.name == "Malo" for p in products):
            return error()
        return [MILKS] * len(products)

    classifier = FakeClassifier(answer)

    assert classify_with_ai(session, classifier) == 3
    assert {key[1] for key in _rows(session)} == {"uno", "dos", "tres"}
    sizes = [len(call) for call in classifier.calls]
    assert sizes == [4] * 3 + [2] * 3 + [1] * 3 + [1, 2]


def test_a_refusal_splits_without_a_retry(client: TestClient, session: Session, user: User):
    _consent(session, user)
    list_id = _list(client)
    _add(client, list_id, "Bueno")
    _add(client, list_id, "Malo")

    def answer(products):
        return Refused() if any(p.name == "Malo" for p in products) else [MILKS]

    classifier = FakeClassifier(answer)

    assert classify_with_ai(session, classifier) == 1
    assert [len(call) for call in classifier.calls] == [2, 1, 1]


def test_each_batch_logs_its_counts_and_never_a_name(
    client: TestClient, session: Session, user: User, caplog
):
    _consent(session, user)
    list_id = _list(client)
    for name in ("Roto", "Malo", "Nada", "Cosa", "Leche"):
        _add(client, list_id, name)

    def answer(products):
        names = {p.name for p in products}
        if "Malo" in names:
            return Refused()
        if "Roto" in names:
            return BadAnswer()
        return [MILKS if p.name == "Leche" else None for p in products]

    with caplog.at_level(logging.INFO, logger="app.services.product_category"):
        classify_with_ai(session, FakeClassifier(answer))

    messages = [r.getMessage() for r in caplog.records]
    assert messages == [
        f"classify list={list_id} sent=5 placed=1 none=2 failed=2 reason=blocked,malformed"
    ]


def test_a_clean_batch_logs_no_reason(client: TestClient, session: Session, user: User, caplog):
    _consent(session, user)
    list_id = _list(client)
    _add(client, list_id, "Leche")

    with caplog.at_level(logging.INFO, logger="app.services.product_category"):
        classify_with_ai(session, FakeClassifier())

    assert [r.getMessage() for r in caplog.records] == [
        f"classify list={list_id} sent=1 placed=1 none=0 failed=0 reason=-"
    ]


def test_an_unexpected_error_logs_its_batch_and_keeps_earlier_ones(
    client: TestClient, session: Session, user: User, caplog
):
    _consent(session, user)
    first, second = sorted([_list(client, "Una"), _list(client, "Otra")])
    _add(client, first, "Leche")
    _add(client, second, "Pan")
    rejected = RuntimeError("400")

    def answer(products):
        return rejected if products[0].name == "Pan" else [MILKS]

    with (
        caplog.at_level(logging.INFO, logger="app.services.product_category"),
        pytest.raises(RuntimeError),
    ):
        classify_with_ai(session, FakeClassifier(answer))

    assert _rows(session) == {(first, "leche", ""): (MILKS, "ai")}
    assert [r.getMessage() for r in caplog.records][-1] == (
        f"classify list={second} sent=1 placed=0 none=0 failed=1 reason=error"
    )


def test_an_unavailable_batch_logs_its_failure(
    client: TestClient, session: Session, user: User, caplog
):
    _consent(session, user)
    list_id = _list(client)
    _add(client, list_id, "Leche")

    with caplog.at_level(logging.INFO, logger="app.services.product_category"):
        classify_with_ai(session, FakeClassifier(lambda products: Unavailable()))

    assert [r.getMessage() for r in caplog.records] == [
        f"classify list={list_id} sent=1 placed=0 none=0 failed=1 reason=unavailable"
    ]
    assert all("Leche" not in r.getMessage() for r in caplog.records)


@pytest.fixture(name="trigger")
def trigger_fixture(session: Session, monkeypatch):
    monkeypatch.setattr(get_settings(), "classify_trigger_token", "s3cret")
    app = FastAPI()
    app.include_router(internal.router)

    def _get_session():
        yield session

    app.dependency_overrides[get_session] = _get_session
    with TestClient(app) as client:
        yield app, client


def test_the_endpoint_reports_the_ai_placements(
    trigger, client: TestClient, session: Session, user: User
):
    app, triggered = trigger
    _consent(session, user)
    _add(client, _list(client), "Leche")
    app.dependency_overrides[get_classifier] = FakeClassifier

    resp = triggered.post("/internal/products/classify", headers={"X-Trigger-Token": "s3cret"})

    assert resp.json() == {"placed_from_ean": 0, "placed_by_ai": 1}


def test_the_endpoint_skips_the_ai_with_no_model(
    trigger, client: TestClient, session: Session, user: User, monkeypatch
):
    _, triggered = trigger
    monkeypatch.setattr(get_settings(), "classify_model", "")
    _consent(session, user)
    _add(client, _list(client), "Leche")

    resp = triggered.post("/internal/products/classify", headers={"X-Trigger-Token": "s3cret"})

    assert resp.json() == {"placed_from_ean": 0, "placed_by_ai": 0}
    assert _rows(session) == {}


@pytest.mark.parametrize(("token", "code"), [(None, 401), ("wrong", 401)])
def test_the_token_is_checked_before_the_classifier_is_built(trigger, monkeypatch, token, code):
    _, triggered = trigger
    monkeypatch.setattr(get_settings(), "classify_model", "gemini-test")
    built: list[str] = []
    monkeypatch.setattr(classifier_module.genai, "Client", lambda **_: built.append("client"))
    headers = {"X-Trigger-Token": token} if token else {}

    resp = triggered.post("/internal/products/classify", headers=headers)

    assert resp.status_code == code
    assert built == []


def test_a_disabled_endpoint_never_builds_the_classifier(trigger, monkeypatch):
    _, triggered = trigger
    monkeypatch.setattr(get_settings(), "classify_trigger_token", "")
    monkeypatch.setattr(get_settings(), "classify_model", "gemini-test")
    built: list[str] = []
    monkeypatch.setattr(classifier_module.genai, "Client", lambda **_: built.append("client"))

    resp = triggered.post("/internal/products/classify", headers={"X-Trigger-Token": "s3cret"})

    assert resp.status_code == 404
    assert built == []
