import pytest
from sqlalchemy import event
from sqlalchemy.exc import OperationalError
from sqlmodel import Session

from app.db.models import BarcodeCache
from app.services.off_product import OffProduct
from scripts import backfill_off_categories as backfill

LECHE = OffProduct(
    name="Leche entera de OFF",
    brand="Otra",
    stores="Otra tienda",
    quantity="6 x 1 l",
    categories_tags=["en:dairies", "en:milks", "en:whole-milks"],
    category="en:whole-milks",
)


def _cached(session: Session, ean: str, **fields) -> BarcodeCache:
    row = BarcodeCache(ean=ean, name="Leche entera", brand="Hacendado", quantity="1 l", **fields)
    session.add(row)
    session.commit()
    return row


def _backfill(session: Session, fetch, **kwargs) -> backfill.Plan:
    return backfill.backfill(session, write=True, fetch=fetch, pause=lambda: None, **kwargs)


def test_a_dry_run_plans_the_changes_and_writes_nothing(session: Session):
    row = _cached(session, "8480000000001")

    planned = backfill.backfill(session, write=False, fetch=lambda ean: LECHE, pause=lambda: None)
    session.commit()

    session.refresh(row)
    assert [c.category for c in planned.changes] == ["en:whole-milks"]
    assert row.categories_tags is None
    assert row.category is None


def test_fills_the_categories_and_keeps_the_rest(session: Session):
    row = _cached(session, "8480000000001")

    _backfill(session, lambda ean: LECHE)

    session.refresh(row)
    assert row.categories_tags == ["en:dairies", "en:milks", "en:whole-milks"]
    assert row.category == "en:whole-milks"
    assert (row.name, row.brand, row.stores, row.quantity) == (
        "Leche entera",
        "Hacendado",
        None,
        "1 l",
    )


def test_rows_already_looked_up_are_not_asked_again(session: Session):
    _cached(session, "8480000000001", categories_tags=[], category=None)
    _cached(session, "8480000000002", categories_tags=["en:milks"], category="en:milks")
    pending = _cached(session, "8480000000003")
    asked: list[str] = []

    _backfill(session, lambda ean: asked.append(ean) or LECHE)

    assert asked == [pending.ean]


def test_an_ean_off_does_not_answer_stays_pending(session: Session):
    row = _cached(session, "8480000000001")

    planned = _backfill(session, lambda ean: None)

    session.refresh(row)
    assert planned.unanswered == [row]
    assert row.categories_tags is None


def test_no_categories_in_off_is_stored_as_an_empty_list(session: Session):
    row = _cached(session, "8480000000001")
    bare = OffProduct("Leche", None, None, None, categories_tags=[], category=None)

    _backfill(session, lambda ean: bare)

    session.refresh(row)
    assert row.categories_tags == []
    assert (
        backfill.backfill(session, write=False, fetch=lambda ean: LECHE, pause=lambda: None).changes
        == []
    )


def test_pauses_between_lookups_not_before_the_first(session: Session):
    for ean in ("8480000000001", "8480000000002", "8480000000003"):
        _cached(session, ean)
    pauses: list[None] = []

    backfill.backfill(
        session, write=False, fetch=lambda ean: LECHE, pause=lambda: pauses.append(None)
    )

    assert len(pauses) == 2


def test_commits_each_batch_before_the_lookups_that_follow(session: Session):
    for ean in ("8480000000001", "8480000000002", "8480000000003"):
        _cached(session, ean)
    commits: list[None] = []
    event.listen(session, "after_commit", lambda s: commits.append(None))
    commits_at_lookup: dict[str, int] = {}

    def fetch(ean: str) -> OffProduct:
        commits_at_lookup[ean] = len(commits)
        return LECHE

    _backfill(session, fetch, batch=2)

    assert commits_at_lookup == {"8480000000001": 0, "8480000000002": 0, "8480000000003": 1}
    assert len(commits) == 2


def test_the_dry_run_session_refuses_writes(session: Session):
    backfill._read_only(session)
    session.add(BarcodeCache(ean="8480000000001", name="Leche"))

    try:
        with pytest.raises(OperationalError):
            session.commit()
    finally:
        session.rollback()
        session.connection().exec_driver_sql("PRAGMA query_only = OFF")
