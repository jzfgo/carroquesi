import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from firebase_admin import auth as firebase_auth
from firebase_admin import credentials
from sqlmodel import Session, select

from app.core import firebase
from app.db.models import ListMember, User
from app.db.session import get_session


def _clear_default(session: Session, list_id: str) -> None:
    member = session.exec(select(ListMember).where(ListMember.list_id == list_id)).one()
    member.is_default = False
    session.add(member)
    session.commit()


def test_first_list_is_auto_assigned_as_default(client: TestClient):
    created = client.post("/lists", json={"name": "First"}).json()
    assert created["is_default"] is True

    response = client.get("/lists/default/items")
    assert response.status_code == 200
    added = client.post("/lists/default/items", json={"name": "milk"}).json()
    assert added["list_id"] == created["id"]


def test_default_ignores_most_recently_updated(client: TestClient):
    first = client.post("/lists", json={"name": "First"}).json()
    second = client.post("/lists", json={"name": "Second"}).json()
    client.patch(f"/lists/{second['id']}", json={"name": "Second!"})

    added = client.post("/lists/default/items", json={"name": "milk"}).json()
    assert added["list_id"] == first["id"]


def test_set_default_switches_and_clears_prior(client: TestClient):
    first = client.post("/lists", json={"name": "First"}).json()
    second = client.post("/lists", json={"name": "Second"}).json()

    resp = client.put(f"/lists/{second['id']}/default")
    assert resp.status_code == 204

    added = client.post("/lists/default/items", json={"name": "milk"}).json()
    assert added["list_id"] == second["id"]

    lists = {lst["id"]: lst["is_default"] for lst in client.get("/lists").json()}
    assert lists[second["id"]] is True
    assert lists[first["id"]] is False


def test_default_404s_when_user_has_no_lists(client: TestClient):
    response = client.get("/lists/default/items")
    assert response.status_code == 404


def test_default_404s_when_lists_exist_but_none_flagged(client: TestClient, session: Session):
    created = client.post("/lists", json={"name": "Only"}).json()
    _clear_default(session, created["id"])

    response = client.get("/lists/default/items")
    assert response.status_code == 404


def test_deleting_default_leaves_no_default_no_promotion(client: TestClient):
    first = client.post("/lists", json={"name": "First"}).json()
    client.post("/lists", json={"name": "Second"})

    assert client.delete(f"/lists/{first['id']}").status_code == 204

    assert client.get("/lists/default/items").status_code == 404
    remaining = client.get("/lists").json()
    assert all(lst["is_default"] is False for lst in remaining)


def test_joining_a_list_auto_assigns_default_for_a_new_user(
    client: TestClient, other_client: TestClient
):
    shared = client.post("/lists", json={"name": "Shared"}).json()
    invite_id = client.post(f"/lists/{shared['id']}/invites").json()["id"]

    other_client.post(f"/invites/{invite_id}/accept")

    added = other_client.post("/lists/default/items", json={"name": "milk"}).json()
    assert added["list_id"] == shared["id"]


def test_default_is_per_membership_not_per_list(
    client: TestClient,
    other_client: TestClient,
    session: Session,
    user: User,
    other_user: User,
):
    bob_list = other_client.post("/lists", json={"name": "Bob's"}).json()
    other_client.post("/lists", json={"name": "Bob's extra"})
    alice_own = client.post("/lists", json={"name": "Alice's"}).json()
    shared = client.post("/lists", json={"name": "Shared"}).json()

    invite_id = client.post(f"/lists/{shared['id']}/invites").json()["id"]
    other_client.post(f"/invites/{invite_id}/accept")

    assert client.put(f"/lists/{shared['id']}/default").status_code == 204

    assert client.post("/lists/default/items", json={"name": "a"}).json()["list_id"] == shared["id"]
    assert (
        other_client.post("/lists/default/items", json={"name": "b"}).json()["list_id"]
        == bob_list["id"]
    )

    alice_lists = {lst["id"]: lst["is_default"] for lst in client.get("/lists").json()}
    assert alice_lists[shared["id"]] is True
    assert alice_lists[alice_own["id"]] is False

    bob_lists = {lst["id"]: lst["is_default"] for lst in other_client.get("/lists").json()}
    assert bob_lists[shared["id"]] is False
    assert bob_lists[bob_list["id"]] is True


def _make_auth_app(session: Session) -> FastAPI:
    from app.dependencies import CurrentUser

    auth_app = FastAPI()

    @auth_app.get("/whoami")
    def whoami(current_user: CurrentUser):
        return {"id": current_user.id}

    def _get_session():
        yield session

    auth_app.dependency_overrides[get_session] = _get_session
    return auth_app


def test_certificate_fetch_error_returns_503(session: Session, monkeypatch, caplog):
    def _raise_cert_error(_token: str):
        raise firebase_auth.CertificateFetchError("Could not fetch certs", cause=None)

    monkeypatch.setattr("app.dependencies.verify_id_token", _raise_cert_error)

    with (
        caplog.at_level("WARNING", logger="app.dependencies"),
        TestClient(_make_auth_app(session), raise_server_exceptions=False) as auth_client,
    ):
        response = auth_client.get("/whoami", headers={"Authorization": "Bearer some-token"})

    assert response.status_code == 503
    assert response.json()["detail"] == "Authentication service unavailable"
    assert "Firebase certificate fetch failed" in caplog.text


def test_broken_firebase_credentials_return_503_not_401(session: Session, monkeypatch, caplog):
    def _broken_certificate(_path):
        raise FileNotFoundError("credentials.json")

    monkeypatch.setattr(firebase, "_app", None)
    monkeypatch.setattr(credentials, "Certificate", _broken_certificate)

    with (
        caplog.at_level("ERROR", logger="app.dependencies"),
        TestClient(_make_auth_app(session), raise_server_exceptions=False) as auth_client,
    ):
        response = auth_client.get("/whoami", headers={"Authorization": "Bearer some-token"})

    assert response.status_code == 503
    assert response.json()["detail"] == "Authentication service unavailable"
    assert "Firebase app initialisation failed" in caplog.text


@pytest.mark.parametrize(
    "error",
    [
        firebase_auth.InvalidIdTokenError("Bad token"),
        firebase_auth.ExpiredIdTokenError("Expired", cause=None),
        firebase_auth.RevokedIdTokenError("Revoked"),
    ],
)
def test_invalid_token_still_returns_401(session: Session, monkeypatch, error):
    def _raise_invalid(_token: str):
        raise error

    monkeypatch.setattr("app.dependencies.verify_id_token", _raise_invalid)

    with TestClient(_make_auth_app(session), raise_server_exceptions=False) as auth_client:
        response = auth_client.get("/whoami", headers={"Authorization": "Bearer bad-token"})

    assert response.status_code == 401
    assert response.json()["detail"] == "Invalid token"
