import importlib.util
import uuid
from datetime import UTC, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest
import sqlalchemy as sa
from alembic.config import Config
from sqlalchemy.exc import IntegrityError
from sqlmodel import SQLModel

from alembic import command
from app.core.config import get_settings

BACKEND_DIR = Path(__file__).resolve().parent.parent
ALEMBIC_INI = BACKEND_DIR / "alembic.ini"

PRE_PURCHASES_REVISION = "88134f3d9290"
PURCHASES_MIGRATION = (
    BACKEND_DIR / "alembic" / "versions" / "45e4c812fc12_add_purchases_and_link_list_items_and_.py"
)


@pytest.fixture
def file_db_url(tmp_path: Path) -> str:
    return f"sqlite:///{tmp_path / 'migrations.db'}"


@pytest.fixture
def alembic_config(file_db_url: str, monkeypatch: pytest.MonkeyPatch) -> Config:
    monkeypatch.setattr(get_settings(), "database_url", file_db_url)
    return Config(str(ALEMBIC_INI))


def test_a_percent_sign_in_the_database_url_reaches_alembic(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "database_url", f"sqlite:///{tmp_path}/p%40ss.db")

    command.current(Config(str(ALEMBIC_INI)))

    assert (tmp_path / "p@ss.db").exists()


def _engine(file_db_url: str) -> sa.Engine:
    return sa.create_engine(file_db_url)


def _insert_household(conn: sa.Connection, list_id: str) -> None:
    now = datetime(2026, 1, 1, 0, 0, 0)
    conn.execute(
        sa.text(
            "INSERT INTO users (id, firebase_uid, email, created_at) "
            "VALUES (:id, :uid, :email, :now)"
        ),
        {"id": f"user-{list_id}", "uid": f"uid-{list_id}", "email": f"{list_id}@x.com", "now": now},
    )
    conn.execute(
        sa.text(
            "INSERT INTO lists (id, name, owner_id, created_at, updated_at) "
            "VALUES (:id, :name, :owner_id, :now, :now)"
        ),
        {"id": list_id, "name": "Household", "owner_id": f"user-{list_id}", "now": now},
    )


def _insert_purchased_item(
    conn: sa.Connection,
    list_id: str,
    purchased_at: str,
    price_store: str | None = None,
) -> str:
    item_id = str(uuid.uuid4())
    now = datetime(2026, 1, 1, 0, 0, 0)
    conn.execute(
        sa.text(
            "INSERT INTO list_items "
            "(id, list_id, name, added_by, created_at, updated_at, stores, "
            " purchased_at, price_store) "
            "VALUES (:id, :list_id, :name, :added_by, :now, :now, :stores, "
            " :purchased_at, :price_store)"
        ),
        {
            "id": item_id,
            "list_id": list_id,
            "name": "Milk",
            "added_by": f"user-{list_id}",
            "now": now,
            "stores": "[]",
            "purchased_at": purchased_at,
            "price_store": price_store,
        },
    )
    return item_id


def _insert_unpurchased_item(conn: sa.Connection, list_id: str) -> str:
    item_id = str(uuid.uuid4())
    now = datetime(2026, 1, 1, 0, 0, 0)
    conn.execute(
        sa.text(
            "INSERT INTO list_items "
            "(id, list_id, name, added_by, created_at, updated_at, stores) "
            "VALUES (:id, :list_id, :name, :added_by, :now, :now, '[]')"
        ),
        {
            "id": item_id,
            "list_id": list_id,
            "name": "Bread",
            "added_by": f"user-{list_id}",
            "now": now,
        },
    )
    return item_id


def test_upgrade_head_creates_purchases_table(alembic_config: Config, file_db_url: str) -> None:
    command.upgrade(alembic_config, "head")

    inspector = sa.inspect(_engine(file_db_url))
    assert "purchases" in inspector.get_table_names()


def test_schema_matches_models_after_upgrade(alembic_config: Config, file_db_url: str) -> None:
    command.upgrade(alembic_config, "head")

    inspector = sa.inspect(_engine(file_db_url))
    actual_tables = set(inspector.get_table_names()) - {"alembic_version"}
    expected_tables = set(SQLModel.metadata.tables.keys())
    assert actual_tables == expected_tables

    for table_name in expected_tables:
        actual_columns = {c["name"] for c in inspector.get_columns(table_name)}
        expected_columns = {c.name for c in SQLModel.metadata.tables[table_name].columns}
        assert actual_columns == expected_columns, f"column drift on {table_name}"

    index_names = {ix["name"] for ix in inspector.get_indexes("purchases")}
    assert "uq_purchases_open_per_list" in index_names
    list_item_indexes = {ix["name"] for ix in inspector.get_indexes("list_items")}
    assert "ix_list_items_list_id_name_folded" in list_item_indexes


def test_migration_helper_agrees_with_the_live_boundary_rule() -> None:
    from app.services.trips import tears_off_at_for

    spec = importlib.util.spec_from_file_location("purchases_migration", PURCHASES_MIGRATION)
    assert spec is not None and spec.loader is not None
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)

    madrid = ZoneInfo("Europe/Madrid")
    instants = [
        datetime(2026, 1, 15, 12, 0, 0),
        datetime(2026, 7, 28, 21, 30, 0),
        datetime(2026, 7, 28, 22, 30, 0),
        datetime(2026, 3, 29, 0, 30, 0),
        datetime(2026, 10, 25, 0, 30, 0),
        datetime(2026, 12, 31, 23, 30, 0),
    ]
    for instant in instants:
        assert migration._tears_off_at_for(instant) == tears_off_at_for(
            instant.replace(tzinfo=UTC), madrid
        ).replace(tzinfo=None), instant


def test_backfilled_tears_off_at_matches_the_live_trip_boundary_rule(
    alembic_config: Config, file_db_url: str
) -> None:
    from app.services.trips import tears_off_at_for

    command.upgrade(alembic_config, PRE_PURCHASES_REVISION)
    list_id = str(uuid.uuid4())
    engine = _engine(file_db_url)
    purchased_at = "2026-07-28T21:30:00"
    with engine.begin() as conn:
        _insert_household(conn, list_id)
        _insert_purchased_item(conn, list_id, purchased_at)

    command.upgrade(alembic_config, "head")

    with engine.begin() as conn:
        trip = (
            conn.execute(
                sa.text("SELECT tears_off_at FROM purchases WHERE list_id = :list_id"),
                {"list_id": list_id},
            )
            .mappings()
            .one()
        )
    expected = tears_off_at_for(
        datetime.fromisoformat(purchased_at).replace(tzinfo=UTC), ZoneInfo("Europe/Madrid")
    )
    stored = datetime.fromisoformat(str(trip["tears_off_at"]))
    assert stored.replace(tzinfo=stored.tzinfo or UTC) == expected


def test_open_per_list_index_is_unique_and_partial(
    alembic_config: Config, file_db_url: str
) -> None:
    command.upgrade(alembic_config, "head")
    list_id = str(uuid.uuid4())
    engine = _engine(file_db_url)
    with engine.begin() as conn:
        _insert_household(conn, list_id)

    tears_off_at = datetime(2026, 7, 29, 22, 0, 0)

    def _insert_trip(closed_at: datetime | None) -> str:
        trip_id = str(uuid.uuid4())
        with engine.begin() as conn:
            conn.execute(
                sa.text(
                    "INSERT INTO purchases "
                    "(id, list_id, opened_at, tears_off_at, closed_at, store, total) "
                    "VALUES (:id, :list_id, :opened_at, :tears_off_at, :closed_at, NULL, NULL)"
                ),
                {
                    "id": trip_id,
                    "list_id": list_id,
                    "opened_at": tears_off_at,
                    "tears_off_at": tears_off_at,
                    "closed_at": closed_at,
                },
            )
        return trip_id

    _insert_trip(closed_at=None)

    with pytest.raises(IntegrityError):
        _insert_trip(closed_at=None)

    closed_id = _insert_trip(closed_at=tears_off_at)

    with engine.begin() as conn:
        row = conn.execute(
            sa.text("SELECT id FROM purchases WHERE id = :id"), {"id": closed_id}
        ).fetchone()
    assert row is not None


def test_downgrade_reverses_cleanly(alembic_config: Config, file_db_url: str) -> None:
    command.upgrade(alembic_config, "head")
    command.downgrade(alembic_config, PRE_PURCHASES_REVISION)

    inspector = sa.inspect(_engine(file_db_url))
    assert "purchases" not in inspector.get_table_names()
    list_items_columns = {c["name"] for c in inspector.get_columns("list_items")}
    assert "purchase_id" not in list_items_columns
    receipt_scans_columns = {c["name"] for c in inspector.get_columns("receipt_scans")}
    assert "purchase_id" not in receipt_scans_columns


def test_backfill_groups_by_madrid_local_day_not_utc_day(
    alembic_config: Config, file_db_url: str
) -> None:
    command.upgrade(alembic_config, PRE_PURCHASES_REVISION)
    list_id = str(uuid.uuid4())
    engine = _engine(file_db_url)
    with engine.begin() as conn:
        _insert_household(conn, list_id)
        item_a = _insert_purchased_item(conn, list_id, "2026-07-28T21:30:00")
        item_b = _insert_purchased_item(conn, list_id, "2026-07-28T22:30:00")

    command.upgrade(alembic_config, "head")

    with engine.begin() as conn:
        purchases = conn.execute(
            sa.text("SELECT id FROM purchases WHERE list_id = :list_id"), {"list_id": list_id}
        ).fetchall()
        assert len(purchases) == 2

        rows = conn.execute(
            sa.text("SELECT id, purchase_id FROM list_items WHERE id IN (:a, :b)"),
            {"a": item_a, "b": item_b},
        ).fetchall()
    purchase_ids_by_item = {row.id: row.purchase_id for row in rows}
    assert purchase_ids_by_item[item_a] is not None
    assert purchase_ids_by_item[item_b] is not None
    assert purchase_ids_by_item[item_a] != purchase_ids_by_item[item_b]


def test_one_days_shopping_lands_in_one_trip(alembic_config: Config, file_db_url: str) -> None:
    command.upgrade(alembic_config, PRE_PURCHASES_REVISION)
    list_id = str(uuid.uuid4())
    engine = _engine(file_db_url)
    with engine.begin() as conn:
        _insert_household(conn, list_id)
        earliest = _insert_purchased_item(conn, list_id, "2026-07-28T10:00:00", "Mercadona")
        _insert_purchased_item(conn, list_id, "2026-07-28T15:00:00", "Mercadona")

    command.upgrade(alembic_config, "head")

    with engine.begin() as conn:
        purchases = (
            conn.execute(
                sa.text("SELECT * FROM purchases WHERE list_id = :list_id"), {"list_id": list_id}
            )
            .mappings()
            .all()
        )
    assert len(purchases) == 1
    trip = purchases[0]
    assert datetime.fromisoformat(str(trip["opened_at"])) == datetime(2026, 7, 28, 10, 0, 0)
    assert trip["closed_at"] is None
    assert trip["store"] == "Mercadona"
    assert trip["total"] is None

    with engine.begin() as conn:
        earliest_row = (
            conn.execute(
                sa.text("SELECT purchase_id FROM list_items WHERE id = :id"), {"id": earliest}
            )
            .mappings()
            .one()
        )
    assert earliest_row["purchase_id"] == trip["id"]


def test_two_distinct_stores_backfill_to_null_store(
    alembic_config: Config, file_db_url: str
) -> None:
    command.upgrade(alembic_config, PRE_PURCHASES_REVISION)
    list_id = str(uuid.uuid4())
    engine = _engine(file_db_url)
    with engine.begin() as conn:
        _insert_household(conn, list_id)
        _insert_purchased_item(conn, list_id, "2026-07-28T10:00:00", "Mercadona")
        _insert_purchased_item(conn, list_id, "2026-07-28T15:00:00", "Carrefour")

    command.upgrade(alembic_config, "head")

    with engine.begin() as conn:
        purchases = conn.execute(
            sa.text("SELECT store FROM purchases WHERE list_id = :list_id"), {"list_id": list_id}
        ).fetchall()
    assert len(purchases) == 1
    assert purchases[0].store is None


def test_unpurchased_items_get_no_purchase_id(alembic_config: Config, file_db_url: str) -> None:
    command.upgrade(alembic_config, PRE_PURCHASES_REVISION)
    list_id = str(uuid.uuid4())
    engine = _engine(file_db_url)
    with engine.begin() as conn:
        _insert_household(conn, list_id)
        item_id = _insert_unpurchased_item(conn, list_id)

    command.upgrade(alembic_config, "head")

    with engine.begin() as conn:
        row = (
            conn.execute(
                sa.text("SELECT purchase_id FROM list_items WHERE id = :id"), {"id": item_id}
            )
            .mappings()
            .one()
        )
    assert row["purchase_id"] is None


def test_name_folded_migration_backfills_and_reverses(
    alembic_config: Config, file_db_url: str
) -> None:
    pre_rev = "d4e8a1f05b37"
    command.upgrade(alembic_config, pre_rev)
    list_id = str(uuid.uuid4())
    item_id = str(uuid.uuid4())
    now = datetime(2026, 1, 1, 0, 0, 0)
    engine = _engine(file_db_url)
    with engine.begin() as conn:
        _insert_household(conn, list_id)
        conn.execute(
            sa.text(
                "INSERT INTO list_items "
                "(id, list_id, name, added_by, created_at, updated_at, stores) "
                "VALUES (:id, :list_id, :name, :added_by, :now, :now, '[]')"
            ),
            {
                "id": item_id,
                "list_id": list_id,
                "name": "  Pimentón   de la Vera ",
                "added_by": f"user-{list_id}",
                "now": now,
            },
        )

    command.upgrade(alembic_config, "head")

    with engine.begin() as conn:
        row = (
            conn.execute(
                sa.text("SELECT name_folded FROM list_items WHERE id = :id"), {"id": item_id}
            )
            .mappings()
            .one()
        )
    assert row["name_folded"] == "pimenton de la vera"

    inspector = sa.inspect(engine)
    assert "ix_list_items_list_id_name_folded" in {
        ix["name"] for ix in inspector.get_indexes("list_items")
    }

    command.downgrade(alembic_config, pre_rev)
    inspector = sa.inspect(engine)
    assert "name_folded" not in {c["name"] for c in inspector.get_columns("list_items")}
    assert "ix_list_items_list_id_name_folded" not in {
        ix["name"] for ix in inspector.get_indexes("list_items")
    }


def test_refold_migration_fills_an_item_the_old_revision_added(
    alembic_config: Config, file_db_url: str
) -> None:
    command.upgrade(alembic_config, "13074649b3f4")
    list_id = str(uuid.uuid4())
    item_id = str(uuid.uuid4())
    engine = _engine(file_db_url)
    with engine.begin() as conn:
        _insert_household(conn, list_id)
        conn.execute(
            sa.text(
                "INSERT INTO list_items "
                "(id, list_id, name, added_by, created_at, updated_at, stores) "
                "VALUES (:id, :list_id, 'Pimentón', :added_by, :now, :now, '[]')"
            ),
            {
                "id": item_id,
                "list_id": list_id,
                "added_by": f"user-{list_id}",
                "now": datetime(2026, 1, 1, 0, 0, 0),
            },
        )

    command.upgrade(alembic_config, "head")

    with engine.begin() as conn:
        folded = conn.execute(
            sa.text("SELECT name_folded FROM list_items WHERE id = :id"), {"id": item_id}
        ).scalar_one()
    assert folded == "pimenton"


def test_drop_user_list_prefs_migration_drops_and_recreates(
    alembic_config: Config, file_db_url: str
) -> None:
    pre_rev = "b8e2f4a6c1d9"
    command.upgrade(alembic_config, pre_rev)
    engine = _engine(file_db_url)
    inspector = sa.inspect(engine)
    assert "user_list_prefs" in inspector.get_table_names()
    assert "ix_user_list_prefs_user_id" in {
        ix["name"] for ix in inspector.get_indexes("user_list_prefs")
    }

    command.upgrade(alembic_config, "head")
    inspector = sa.inspect(engine)
    assert "user_list_prefs" not in inspector.get_table_names()

    command.downgrade(alembic_config, pre_rev)
    inspector = sa.inspect(engine)
    assert "user_list_prefs" in inspector.get_table_names()
    assert {c["name"] for c in inspector.get_columns("user_list_prefs")} == {
        "id",
        "user_id",
        "list_id",
        "board",
        "created_at",
    }
    assert "ix_user_list_prefs_user_id" in {
        ix["name"] for ix in inspector.get_indexes("user_list_prefs")
    }
    assert {
        tuple(uq["column_names"]) for uq in inspector.get_unique_constraints("user_list_prefs")
    } == {("user_id", "list_id")}
    assert {
        (tuple(fk["constrained_columns"]), fk["referred_table"], tuple(fk["referred_columns"]))
        for fk in inspector.get_foreign_keys("user_list_prefs")
    } == {
        (("user_id",), "users", ("id",)),
        (("list_id",), "lists", ("id",)),
    }


def _categories(conn: sa.Connection) -> dict[str, str]:
    rows = conn.execute(sa.text("SELECT id, name_es FROM categories")).all()
    return {row.id: row.name_es for row in rows}


def _insert_list_product(
    conn: sa.Connection, list_id: str, name: str, source: str, category: str = "en:beef"
) -> None:
    now = datetime(2026, 1, 1, 0, 0, 0)
    conn.execute(
        sa.text(
            "INSERT INTO list_products "
            "(id, list_id, name_folded, brand_folded, category, category_source, "
            " created_at, updated_at) "
            "VALUES (:id, :list_id, :name, '', :category, :source, :now, :now)"
        ),
        {
            "id": str(uuid.uuid4()),
            "list_id": list_id,
            "name": name,
            "category": category,
            "source": source,
            "now": now,
        },
    )


def test_widen_categories_migration_reshapes_the_vocabulary_and_forgets_ai_guesses(
    alembic_config: Config, file_db_url: str
) -> None:
    pre_rev = "a7c4e91b2d36"
    command.upgrade(alembic_config, pre_rev)
    list_id = str(uuid.uuid4())
    engine = _engine(file_db_url)
    with engine.begin() as conn:
        before = _categories(conn)
        _insert_household(conn, list_id)
        for source in ("ai", "off", "typed"):
            _insert_list_product(conn, list_id, f"producto {source}", source)

    command.upgrade(alembic_config, "cf85e7ffe79b")

    with engine.begin() as conn:
        after = _categories(conn)
        sources = conn.execute(sa.text("SELECT category_source FROM list_products")).scalars()
        assert sorted(sources) == ["off", "typed"]
    assert len(before) == 393
    assert len(after) == 523
    assert len(set(after.values())) == len(after)
    assert "en:lentils" not in after
    assert after["en:canned-lentils"] == "Lentejas cocidas"
    assert after["en:beef"] == "Carne de vacuno"

    command.downgrade(alembic_config, pre_rev)

    with engine.begin() as conn:
        assert _categories(conn) == before


def _sources(conn: sa.Connection) -> tuple[list, list]:
    items = conn.execute(sa.text("SELECT pack_source, pack_container_source FROM list_items"))
    products = conn.execute(sa.text("SELECT category_source FROM list_products")).scalars()
    return sorted(items.all(), key=repr), list(products)


def test_rename_off_source_migration_rewrites_every_source_column(
    alembic_config: Config, file_db_url: str
) -> None:
    pre_rev = "cf85e7ffe79b"
    command.upgrade(alembic_config, pre_rev)
    list_id = str(uuid.uuid4())
    engine = _engine(file_db_url)
    with engine.begin() as conn:
        _insert_household(conn, list_id)
        for pack, container in (("off", "off"), ("off", "manual"), ("copied", None)):
            item_id = _insert_unpurchased_item(conn, list_id)
            conn.execute(
                sa.text(
                    "UPDATE list_items SET pack_source = :pack, pack_container_source = :container "
                    "WHERE id = :id"
                ),
                {"pack": pack, "container": container, "id": item_id},
            )
        _insert_list_product(conn, list_id, "leche", "off")
        before = _sources(conn)

    command.upgrade(alembic_config, "head")

    with engine.begin() as conn:
        items, products = _sources(conn)
    assert items == sorted(
        [("openfoodfacts", "openfoodfacts"), ("openfoodfacts", "manual"), ("copied", None)],
        key=repr,
    )
    assert products == ["openfoodfacts"]

    command.downgrade(alembic_config, pre_rev)

    with engine.begin() as conn:
        assert _sources(conn) == before


def test_leftover_off_sources_are_renamed_once_more(
    alembic_config: Config, file_db_url: str
) -> None:
    command.upgrade(alembic_config, "c4a7e19d5b83")
    list_id = str(uuid.uuid4())
    engine = _engine(file_db_url)
    with engine.begin() as conn:
        _insert_household(conn, list_id)
        _insert_unpurchased_item(conn, list_id)
        conn.execute(
            sa.text("UPDATE list_items SET pack_source = 'off', pack_container_source = 'off'")
        )
        _insert_list_product(conn, list_id, "leche", "off")
        _insert_list_product(conn, list_id, "pan", "typed")

    command.upgrade(alembic_config, "d2f5a8c04e71")

    with engine.begin() as conn:
        items, products = _sources(conn)
    assert items == [("openfoodfacts", "openfoodfacts")]
    assert sorted(products) == ["openfoodfacts", "typed"]


def test_split_categories_migration_forgets_only_the_guesses_it_must(
    alembic_config: Config, file_db_url: str
) -> None:
    pre_rev = "0c569391b5cf"
    command.upgrade(alembic_config, pre_rev)
    list_id = str(uuid.uuid4())
    engine = _engine(file_db_url)
    stored = [
        ("en:beef", "ai"),
        ("en:beef", "openfoodfacts"),
        ("en:beef", "typed"),
        ("en:toothbrushes", "typed"),
        ("en:hamburgers", "ai"),
        ("en:household-cleaning-products", "ai"),
        ("en:household-cleaning-products", "openfoodfacts"),
        ("en:household-cleaning-products", "typed"),
        ("en:chicken-eggs", "openfoodfacts"),
        ("en:chicken-eggs", "typed"),
    ]
    with engine.begin() as conn:
        before = _categories(conn)
        _insert_household(conn, list_id)
        for index, (category, source) in enumerate(stored):
            _insert_list_product(conn, list_id, f"producto {index}", source, category)

    command.upgrade(alembic_config, "b81d6f3a27ce")

    with engine.begin() as conn:
        after = _categories(conn)
        rows = conn.execute(sa.text("SELECT category, category_source FROM list_products")).all()
    assert sorted(tuple(row) for row in rows) == [
        ("en:beef", "openfoodfacts"),
        ("en:beef", "typed"),
        ("en:eggs", "openfoodfacts"),
        ("en:eggs", "typed"),
        ("en:hamburgers", "ai"),
        ("en:household-cleaning-products", "ai"),
        ("en:household-cleaning-products", "openfoodfacts"),
        ("en:household-cleaning-products", "typed"),
        ("en:toothbrushes", "typed"),
    ]
    assert len(after) == 528
    assert len(set(after.values())) == len(after)
    assert {category for category, _ in rows} - set(after) == {"en:household-cleaning-products"}

    command.downgrade(alembic_config, pre_rev)

    with engine.begin() as conn:
        assert _categories(conn) == before


def test_receipt_mappings_migration_keeps_one_name_per_person(
    alembic_config: Config, file_db_url: str
) -> None:
    pre_rev = "b81d6f3a27ce"
    command.upgrade(alembic_config, pre_rev)
    engine = _engine(file_db_url)
    insert = sa.text(
        "INSERT INTO receipt_name_mappings (id, store, receipt_name, item_name, confirmed_by, "
        "use_count, created_at, updated_at) VALUES (:id, 'dia', 'lche', :id, :user, 1, :at, :at)"
    )
    names = sa.text("SELECT item_name FROM receipt_name_mappings ORDER BY item_name")
    old = {"id": "old", "user": "user-a", "at": datetime(2026, 1, 1)}
    new = {"id": "new", "user": "user-b", "at": datetime(2026, 2, 1)}
    with engine.begin() as conn:
        _insert_household(conn, "a")
        _insert_household(conn, "b")
        conn.execute(insert, old)

    command.upgrade(alembic_config, "c4a7e19d5b83")

    with engine.begin() as conn:
        conn.execute(insert, new)
        assert conn.execute(names).scalars().all() == ["new", "old"]
    with pytest.raises(IntegrityError), engine.begin() as conn:
        conn.execute(insert, {**new, "id": "again"})

    command.downgrade(alembic_config, pre_rev)

    with engine.begin() as conn:
        assert conn.execute(names).scalars().all() == ["new"]
    with pytest.raises(IntegrityError), engine.begin() as conn:
        conn.execute(insert, old)


def test_change_log_migration_starts_every_list_with_one_row(
    alembic_config: Config, file_db_url: str
) -> None:
    command.upgrade(alembic_config, "56b86201b309")
    engine = _engine(file_db_url)
    with engine.begin() as conn:
        _insert_household(conn, "list-1")
        _insert_household(conn, "list-2")

    command.upgrade(alembic_config, "c4a7d19e2b83")

    with engine.connect() as conn:
        rows = conn.execute(
            sa.text("SELECT list_id, revision, kind, entity_id FROM list_changes ORDER BY list_id")
        ).all()
    assert [tuple(row) for row in rows] == [
        ("list-1", 0, "list", "list-1"),
        ("list-2", 0, "list", "list-2"),
    ]

    command.downgrade(alembic_config, "56b86201b309")
    inspector = sa.inspect(_engine(file_db_url))
    assert "list_changes" not in inspector.get_table_names()
    assert "revision" not in {c["name"] for c in inspector.get_columns("lists")}
