import os

# Set env vars before any app modules are imported so pydantic-settings picks
# them up and the cached engine in app.db.session uses SQLite.
os.environ.setdefault("DATABASE_URL", "sqlite://")
os.environ.setdefault("FIREBASE_CREDENTIALS_PATH", "firebase-credentials.json")

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlmodel import Session, SQLModel, create_engine
from sqlmodel.pool import StaticPool

from app.db.models import User
from app.db.session import get_session
from app.dependencies import get_current_user


@pytest.fixture(name="engine")
def engine_fixture():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    SQLModel.metadata.create_all(engine)
    yield engine
    SQLModel.metadata.drop_all(engine)


@pytest.fixture(name="foreign_keys_enforced")
def foreign_keys_enforced_fixture(engine):
    with engine.connect() as conn:
        conn.exec_driver_sql("PRAGMA foreign_keys=ON")


@pytest.fixture(name="session")
def session_fixture(engine):
    with Session(engine) as session:
        yield session


@pytest.fixture(name="user")
def user_fixture(session: Session) -> User:
    user = User(firebase_uid="uid-alice", display_name="Alice", email="alice@example.com")
    session.add(user)
    session.commit()
    session.refresh(user)
    return user


@pytest.fixture(name="other_user")
def other_user_fixture(session: Session) -> User:
    user = User(firebase_uid="uid-bob", display_name="Bob", email="bob@example.com")
    session.add(user)
    session.commit()
    session.refresh(user)
    return user


def _make_client(session: Session, user: User) -> TestClient:
    """Return a TestClient wired to a fresh app copy with the given user/session."""

    # Build a thin wrapper: new app that mounts the same router but has its own
    # dependency_overrides dict, so two clients in the same test don't conflict.
    from fastapi.middleware.cors import CORSMiddleware

    from app.core.config import get_settings
    from app.routers import (
        admin,
        auth,
        barcode,
        chains,
        feedback,
        invites,
        items,
        lists,
        members,
        notifications,
        prices,
        purchases,
        receipt,
        shortcuts,
        stores,
        suggestions,
        waitlist,
    )

    test_app = FastAPI()
    test_app.add_middleware(
        CORSMiddleware,
        allow_origins=get_settings().allowed_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    test_app.include_router(auth.router)
    test_app.include_router(auth.users_router)
    test_app.include_router(admin.router)
    test_app.include_router(lists.router)
    test_app.include_router(members.router)
    test_app.include_router(members.owner_router)
    test_app.include_router(items.router)
    test_app.include_router(invites.router)
    test_app.include_router(invites.list_invites_router)
    test_app.include_router(suggestions.router)
    test_app.include_router(barcode.router)
    test_app.include_router(chains.router)
    test_app.include_router(prices.router)
    test_app.include_router(purchases.router)
    test_app.include_router(receipt.router)
    test_app.include_router(stores.router)
    test_app.include_router(feedback.router)
    test_app.include_router(waitlist.router)
    test_app.include_router(shortcuts.router)
    test_app.include_router(notifications.router)
    test_app.include_router(notifications.list_seen_router)

    def _get_session():
        yield session

    def _get_current_user():
        return user

    test_app.dependency_overrides[get_session] = _get_session
    test_app.dependency_overrides[get_current_user] = _get_current_user
    return TestClient(test_app)


@pytest.fixture(name="client")
def client_fixture(session: Session, user: User):
    client = _make_client(session, user)
    with client:
        yield client


@pytest.fixture(name="other_client")
def other_client_fixture(session: Session, other_user: User):
    client = _make_client(session, other_user)
    with client:
        yield client


@pytest.fixture(name="second_list")
def second_list_fixture(client):
    resp = client.post("/lists", json={"name": "Lista 2"})
    return resp.json()


@pytest.fixture(name="lose_commit_race")
def lose_commit_race_fixture(session: Session, monkeypatch):
    """Make the next commit lose a unique-index race, as on Postgres.

    The SQLite harness serialises on StaticPool, so a real race never
    happens. The fake drops the pending write, commits the rows another
    request wrote in the meantime (none, if not given), and raises the
    IntegrityError the losing request would see. Later commits are real.
    """
    from sqlalchemy.exc import IntegrityError

    real_commit = session.commit

    def lose(*their_rows):
        def commit():
            monkeypatch.setattr(session, "commit", real_commit)
            session.rollback()
            session.add_all(their_rows)
            real_commit()
            raise IntegrityError("INSERT", {}, Exception("unique"))

        monkeypatch.setattr(session, "commit", commit)

    return lose
