from contextlib import contextmanager

import pytest
from sqlalchemy import text

from app.core.config import get_settings
from app.db.session import get_engine, get_session


@pytest.fixture(name="file_db")
def file_db_fixture(tmp_path, monkeypatch):
    monkeypatch.setattr(get_settings(), "database_url", f"sqlite:///{tmp_path / 'pool.db'}")
    get_engine.cache_clear()
    yield
    get_engine().dispose()
    get_engine.cache_clear()


def test_a_connection_closed_while_pooled_is_replaced(file_db):
    open_session = contextmanager(get_session)
    with open_session() as session:
        pooled = session.connection().connection.driver_connection
    assert pooled is not None
    pooled.close()

    with open_session() as session:
        assert session.connection().connection.driver_connection is not pooled
        assert session.connection().execute(text("SELECT 1")).scalar_one() == 1
