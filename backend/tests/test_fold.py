import sqlalchemy as sa
from fastapi.testclient import TestClient
from sqlmodel import Session, col

from app.db.models import List, ListItem
from app.services.fold import backfill_name_folded, fold_name


def test_fold_name_normalizes_case_accents_and_whitespace():
    assert fold_name("  Pimentón   de la Vera ") == "pimenton de la vera"
    assert fold_name("ÁÉÍÓÚ ñ") == "aeiou n"
    assert fold_name("   ́  ") == ""


def test_list_item_hook_keeps_name_folded_in_step_on_insert_and_update(session: Session, user):
    lst = List(name="Casa", owner_id=user.id)
    session.add(lst)
    session.commit()

    item = ListItem(list_id=lst.id, name="Pimentón  Dulce", added_by=user.id)
    session.add(item)
    session.commit()
    session.refresh(item)
    assert item.name_folded == "pimenton dulce"

    item.name = "  Aceite de Oliva "
    session.add(item)
    session.commit()
    session.refresh(item)
    assert item.name_folded == "aceite de oliva"


def test_pack_from_name_strip_keeps_name_folded_in_step(client: TestClient, session: Session):
    lst = client.post("/lists", json={"name": "Casa"}).json()
    created = client.post(f"/lists/{lst['id']}/items", json={"name": "Agua 6x1,5L"}).json()

    item = session.get_one(ListItem, created["id"])
    assert item.name == "Agua"
    assert item.name_folded == "agua"


def test_backfill_name_folded_fills_stale_rows_and_is_idempotent(session: Session, user):
    lst = List(name="Casa", owner_id=user.id)
    session.add(lst)
    session.commit()

    first = ListItem(list_id=lst.id, name="Pimentón", added_by=user.id)
    second = ListItem(list_id=lst.id, name="  Leche   Entera ", added_by=user.id)
    already_good = ListItem(list_id=lst.id, name="Pan", added_by=user.id)
    session.add_all([first, second, already_good])
    session.commit()

    with Session(session.get_bind()) as migration:
        migration.exec(
            sa.update(ListItem)
            .where(col(ListItem.id).in_([first.id, second.id]))
            .values(name_folded="")
        )
        backfill_name_folded(migration)
        migration.commit()
    session.expire_all()

    assert session.get_one(ListItem, first.id).name_folded == "pimenton"
    assert session.get_one(ListItem, second.id).name_folded == "leche entera"
    assert session.get_one(ListItem, already_good.id).name_folded == "pan"

    backfill_name_folded(session)
    session.commit()
    assert session.get_one(ListItem, first.id).name_folded == "pimenton"


def test_backfill_name_folded_rewrites_a_fold_left_behind_by_a_rename(session: Session, user):
    lst = List(name="Casa", owner_id=user.id)
    session.add(lst)
    session.commit()

    renamed = ListItem(list_id=lst.id, name="Pan integral", added_by=user.id)
    in_step = ListItem(list_id=lst.id, name="Leche", added_by=user.id)
    session.add_all([renamed, in_step])
    session.commit()

    with Session(session.get_bind()) as migration:
        migration.exec(
            sa.update(ListItem).where(col(ListItem.id) == renamed.id).values(name_folded="pan")
        )
        backfill_name_folded(migration)
        migration.commit()
    session.expire_all()

    assert session.get_one(ListItem, renamed.id).name_folded == "pan integral"
    assert session.get_one(ListItem, in_step.id).name_folded == "leche"


def test_backfill_name_folded_with_nothing_to_do(session: Session):
    backfill_name_folded(session)
    session.commit()
