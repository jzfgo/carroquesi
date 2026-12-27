from fastapi import FastAPI
from fastapi.testclient import TestClient
from firebase_admin import auth as firebase_auth
from sqlmodel import Session

from app.db.models import User
from app.db.session import get_session


def _default_ids(client: TestClient) -> list[str]:
    return [lst["id"] for lst in client.get("/lists").json() if lst["is_default"]]


def test_first_list_is_auto_assigned_as_default(client: TestClient):
    created = client.post("/lists", json={"name": "First"}).json()
    assert created["is_default"] is True
    assert _default_ids(client) == [created["id"]]


def test_default_ignores_most_recently_updated(client: TestClient):
    first = client.post("/lists", json={"name": "First"}).json()
    second = client.post("/lists", json={"name": "Second"}).json()
    client.patch(f"/lists/{second['id']}", json={"name": "Second!"})

    assert _default_ids(client) == [first["id"]]


def test_set_default_switches_and_clears_prior(client: TestClient):
    client.post("/lists", json={"name": "First"})
    second = client.post("/lists", json={"name": "Second"}).json()

    resp = client.put(f"/lists/{second['id']}/default")
    assert resp.status_code == 204

    assert _default_ids(client) == [second["id"]]


def test_deleting_default_leaves_no_default_no_promotion(client: TestClient):
    first = client.post("/lists", json={"name": "First"}).json()
    client.post("/lists", json={"name": "Second"})

    assert client.delete(f"/lists/{first['id']}").status_code == 204

    assert len(client.get("/lists").json()) == 1
    assert _default_ids(client) == []


def test_joining_a_list_auto_assigns_default_for_a_new_user(
    client: TestClient, other_client: TestClient
):
    shared = client.post("/lists", json={"name": "Shared"}).json()
    invite_id = client.post(f"/lists/{shared['id']}/invites").json()["id"]

    other_client.post(f"/invites/{invite_id}/accept")

    assert _default_ids(other_client) == [shared["id"]]


def test_default_is_per_membership_not_per_list(
    client: TestClient,
    other_client: TestClient,
    session: Session,
    user: User,
    other_user: User,
):
    bob_list = other_client.post("/lists", json={"name": "Bob's"}).json()
    other_client.post("/lists", json={"name": "Bob's extra"})
    client.post("/lists", json={"name": "Alice's"})
    shared = client.post("/lists", json={"name": "Shared"}).json()

    invite_id = client.post(f"/lists/{shared['id']}/invites").json()["id"]
    other_client.post(f"/invites/{invite_id}/accept")

    assert client.put(f"/lists/{shared['id']}/default").status_code == 204

    assert _default_ids(client) == [shared["id"]]
    assert _default_ids(other_client) == [bob_list["id"]]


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


def test_invalid_token_still_returns_401(session: Session, monkeypatch):
    def _raise_invalid(_token: str):
        raise firebase_auth.InvalidIdTokenError("Bad token")

    monkeypatch.setattr("app.dependencies.verify_id_token", _raise_invalid)

    with TestClient(_make_auth_app(session), raise_server_exceptions=False) as auth_client:
        response = auth_client.get("/whoami", headers={"Authorization": "Bearer bad-token"})

    assert response.status_code == 401
    assert response.json()["detail"] == "Invalid token"


def test_no_credentials_returns_401(session: Session):
    with TestClient(_make_auth_app(session), raise_server_exceptions=False) as auth_client:
        response = auth_client.get("/whoami")

    assert response.status_code == 401
    assert response.json()["detail"] == "Not authenticated"
