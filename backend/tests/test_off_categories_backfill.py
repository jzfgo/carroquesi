from typing import NoReturn

import pytest
from sqlalchemy import event
from sqlalchemy.exc import OperationalError
from sqlmodel import Session, select

from app.db.models import BarcodeCache, ListItem
from app.services.off_product import OffProduct, OffRateLimited, OffUnavailable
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


def _line(session: Session, ean: str | None, name: str = "Chocolate con leche") -> None:
    session.add(ListItem(list_id="list", added_by="user", name=name, ean=ean))
    session.commit()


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
    assert [p.row for p in planned.unanswered] == [row]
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


def test_an_ean_on_a_line_with_no_cache_row_gets_a_full_one(session: Session):
    _line(session, "7613035268388")
    _line(session, "7613035268388", name="Chocolate")

    planned = _backfill(session, lambda ean: LECHE)

    row = session.exec(select(BarcodeCache)).one()
    assert (row.ean, row.name, row.brand, row.stores, row.quantity) == (
        "7613035268388",
        "Leche entera de OFF",
        "Otra",
        "Otra tienda",
        "6 x 1 l",
    )
    assert (row.categories_tags, row.category) == (LECHE.categories_tags, "en:whole-milks")
    assert [c.new for c in planned.changes] == [True]


def test_lines_with_a_cached_ean_or_none_are_not_looked_up(session: Session):
    _cached(session, "8480000000001", categories_tags=[], category=None)
    _line(session, "8480000000001")
    _line(session, None)
    asked: list[str] = []

    _backfill(session, lambda ean: asked.append(ean) or LECHE)

    assert asked == []


@pytest.mark.parametrize("ean", ["abc", "761303526838", "7613035268388x"])
def test_an_ean_the_barcode_route_would_refuse_is_not_looked_up(session: Session, ean: str):
    _line(session, ean)
    asked: list[str] = []

    _backfill(session, lambda e: asked.append(e) or LECHE)

    assert asked == []
    assert session.exec(select(BarcodeCache)).all() == []


def test_a_dry_run_creates_no_cache_row(session: Session):
    _line(session, "7613035268388")

    planned = backfill.backfill(session, write=False, fetch=lambda ean: LECHE, pause=lambda: None)
    session.commit()

    assert session.exec(select(BarcodeCache)).all() == []
    assert [c.row.ean for c in planned.changes] == ["7613035268388"]


def test_an_uncached_ean_off_does_not_answer_is_reported_with_the_line_name(session: Session):
    _line(session, "7613035268388", name="Chocolate")
    _line(session, "7613035268388", name="Bombones")

    planned = _backfill(session, lambda ean: None)

    assert [(p.ean, p.row) for p in planned.unanswered] == [("7613035268388", None)]
    assert planned.unanswered[0].name in {"Chocolate", "Bombones"}
    assert session.exec(select(BarcodeCache)).all() == []


def test_the_dry_run_session_refuses_writes(session: Session):
    backfill._read_only(session)
    session.add(BarcodeCache(ean="8480000000001", name="Leche"))

    try:
        with pytest.raises(OperationalError):
            session.commit()
    finally:
        session.rollback()
        session.connection().exec_driver_sql("PRAGMA query_only = OFF")


def test_an_unavailable_off_leaves_the_ean_unanswered(session: Session):
    row = _cached(session, "8480000123456")

    def fetch(ean: str) -> NoReturn:
        raise OffUnavailable

    planned = _backfill(session, fetch)
    assert planned.changes == []
    assert [p.row for p in planned.unanswered] == [row]


def test_a_rate_limit_stops_the_run_and_leaves_the_rest_unanswered(session: Session):
    first = _cached(session, "8480000000001")
    second = _cached(session, "8480000000002")
    third = _cached(session, "8480000000003")
    asked: list[str] = []

    def fetch(ean: str) -> OffProduct:
        asked.append(ean)
        if ean == second.ean:
            raise OffRateLimited
        return LECHE

    planned = _backfill(session, fetch)
    assert asked == [first.ean, second.ean]
    assert [c.row for c in planned.changes] == [first]
    assert [p.row for p in planned.unanswered] == [second, third]
