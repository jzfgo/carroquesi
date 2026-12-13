from datetime import UTC, datetime

from fastapi.testclient import TestClient
from sqlmodel import Session

from app.db.models import ChainArticleMapping, ListItem, ReceiptNameMapping, User
from app.db.models import List as ShoppingList
from scripts import backfill_pack_containers as backfill

NOW = datetime(2026, 12, 12, 10, 0, tzinfo=UTC)
WRITTEN = datetime(2026, 10, 1, 10, 0, tzinfo=UTC)
BRIK = {"count": 1, "content": None, "unit": None, "container": "brik"}


def _list_id(client: TestClient) -> str:
    return client.post("/lists", json={"name": "Casa"}).json()["id"]


def _line(session: Session, user: User, list_id: str, name: str, **fields) -> ListItem:
    line = ListItem(list_id=list_id, added_by=user.id, name=name, updated_at=WRITTEN, **fields)
    session.add(line)
    session.commit()
    return line


def _backfill(session: Session) -> backfill.Plan:
    plan = backfill.plan(session)
    backfill.apply(session, plan)
    session.commit()
    return plan


def test_a_dry_run_writes_nothing(client: TestClient, session: Session, user: User):
    line = _line(session, user, _list_id(client), "Leche entera Brik")

    plan = backfill.plan(session)
    session.commit()

    session.refresh(line)
    assert [c.name for c in plan.items] == ["Leche entera"]
    assert line.name == "Leche entera Brik"
    assert line.pack is None


def test_a_container_in_the_name_moves_to_the_format(
    client: TestClient, session: Session, user: User
):
    line = _line(session, user, _list_id(client), "Leche entera Brik", purchased_at=NOW)

    _backfill(session)

    session.refresh(line)
    assert line.name == "Leche entera"
    assert line.pack == BRIK
    assert line.pack_source == "name"
    assert line.pack_container_source == "name"
    assert line.updated_at.replace(tzinfo=UTC) == WRITTEN


def test_the_backfill_bumps_the_lists_it_changes(client: TestClient, session: Session, user: User):
    list_id = _list_id(client)
    lst = session.get_one(ShoppingList, list_id)
    lst.updated_at = WRITTEN
    session.add(lst)
    _line(session, user, list_id, "Leche entera Brik")

    _backfill(session)

    session.refresh(lst)
    assert lst.updated_at.replace(tzinfo=UTC) > WRITTEN


def test_the_container_joins_the_size_the_line_already_has(
    client: TestClient, session: Session, user: User
):
    line = _line(
        session,
        user,
        _list_id(client),
        "Leche entera Brik",
        pack_content=1,
        pack_content_unit="l",
        pack_source="manual",
        purchased_at=NOW,
    )

    _backfill(session)

    session.refresh(line)
    assert line.name == "Leche entera"
    assert line.pack == {**BRIK, "content": 1, "unit": "l"}
    assert line.pack_source == "manual"


def test_a_line_with_another_container_is_skipped(client: TestClient, session: Session, user: User):
    line = _line(
        session,
        user,
        _list_id(client),
        "Leche entera Brik",
        pack_container="botella",
        pack_source="manual",
    )

    plan = _backfill(session)

    session.refresh(line)
    assert line.name == "Leche entera Brik"
    assert [s.reason for s in plan.skipped] == ["ya tiene el envase «botella»"]


def test_a_name_with_a_size_too_is_skipped(client: TestClient, session: Session, user: User):
    line = _line(session, user, _list_id(client), "Leche Brik 1L")

    plan = _backfill(session)

    session.refresh(line)
    assert line.name == "Leche Brik 1L"
    assert [s.reason for s in plan.skipped] == ["el nombre trae también un tamaño"]


def test_a_weighed_line_and_a_first_word_container_stay(
    client: TestClient, session: Session, user: User
):
    list_id = _list_id(client)
    weighed = _line(session, user, list_id, "Ternera bandeja", price_per="KILOGRAM")
    bottle = _line(session, user, list_id, "Botella de agua reutilizable")

    plan = _backfill(session)

    session.refresh(weighed)
    session.refresh(bottle)
    assert plan.items == []
    assert [s.reason for s in plan.skipped] == ["se vende al peso"]
    assert weighed.name == "Ternera bandeja"
    assert bottle.name == "Botella de agua reutilizable"


def test_two_pending_lines_never_become_one_name(client: TestClient, session: Session, user: User):
    list_id = _list_id(client)
    _line(session, user, list_id, "Leche Brik")
    _line(session, user, list_id, "Leche Botella")

    plan = _backfill(session)

    assert len(plan.items) == 1
    assert [s.reason for s in plan.skipped] == ["otro «Leche» ya está pendiente"]


def test_a_learned_mapping_follows_the_new_name(client: TestClient, session: Session, user: User):
    mapping = ReceiptNameMapping(
        store="mercadona",
        receipt_name="leche ent brik",
        item_name="Leche entera Brik",
        confirmed_by=user.id,
    )
    session.add(mapping)
    session.commit()

    _backfill(session)

    session.refresh(mapping)
    assert mapping.item_name == "Leche entera"


def test_a_mapping_keeps_the_name_a_skipped_line_keeps(
    client: TestClient, session: Session, user: User
):
    _line(session, user, _list_id(client), "Pechuga de pavo en malla", price_per="KILOGRAM")
    mapping = ReceiptNameMapping(
        store="mercadona",
        receipt_name="pechuga pavo",
        item_name="Pechuga de pavo en malla",
        confirmed_by=user.id,
    )
    session.add(mapping)
    session.commit()

    plan = _backfill(session)

    session.refresh(mapping)
    assert plan.mappings == []
    assert mapping.item_name == "Pechuga de pavo en malla"


def test_an_article_mapping_keeps_the_name_only_in_the_list_that_skipped_it(
    client: TestClient, session: Session, user: User
):
    weighed_list = _list_id(client)
    other_list = client.post("/lists", json={"name": "Playa"}).json()["id"]
    _line(session, user, weighed_list, "Pechuga de pavo en malla", price_per="KILOGRAM")
    _line(session, user, other_list, "Pechuga de pavo en malla", purchased_at=NOW)
    kept, renamed = (
        ChainArticleMapping(
            list_id=list_id,
            chain="mercadona",
            article="12345",
            item_name="Pechuga de pavo en malla",
            confirmed_by=user.id,
        )
        for list_id in (weighed_list, other_list)
    )
    session.add_all([kept, renamed])
    session.commit()

    _backfill(session)

    session.refresh(kept)
    session.refresh(renamed)
    assert kept.item_name == "Pechuga de pavo en malla"
    assert renamed.item_name == "Pechuga de pavo"
