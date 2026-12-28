import pytest
from sqlmodel import create_engine

from app.core.config import DEFAULT_DATABASE_URL, Settings


def test_a_plain_postgres_url_builds_an_engine_on_the_installed_driver():
    settings = Settings(database_url="postgresql://user:p%40ss@db.example/app?sslmode=require")

    engine = create_engine(settings.database_url)

    assert engine.dialect.driver == "psycopg2"
    assert engine.url.password == "p@ss"
    assert engine.url.query == {"sslmode": "require"}


@pytest.mark.parametrize(
    "url", ["sqlite:///./carroquesi.db", "postgresql+psycopg://db.example/app"]
)
def test_a_url_that_is_not_plain_postgres_stays_as_written(url):
    assert Settings(database_url=url).database_url == url


def test_the_default_url_names_the_installed_driver(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)

    settings = Settings(_env_file=None)

    assert DEFAULT_DATABASE_URL.startswith("postgresql://")
    assert settings.database_url.startswith("postgresql+psycopg2://")
