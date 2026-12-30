import os

os.environ.setdefault("DATABASE_URL", "sqlite://")
os.environ.setdefault("FIREBASE_CREDENTIALS_PATH", "firebase-credentials.json")

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlmodel import Session, SQLModel, create_engine
from sqlmodel.pool import StaticPool

from app.db.change_log import LoggedSession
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
    with LoggedSession(engine) as session:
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

    from fastapi.middleware.cors import CORSMiddleware

    from app.core.config import get_settings
    from app.routers import (
        admin,
        auth,
        barcode,
        categories,
        chains,
        changes,
        feedback,
        invites,
        items,
        lists,
        members,
        notifications,
        prices,
        purchases,
        receipt,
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
    test_app.include_router(categories.router)
    test_app.include_router(chains.router)
    test_app.include_router(changes.router)
    test_app.include_router(prices.router)
    test_app.include_router(purchases.router)
    test_app.include_router(receipt.router)
    test_app.include_router(stores.router)
    test_app.include_router(feedback.router)
    test_app.include_router(waitlist.router)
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
