from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.db.models import ApiKey, User


def test_download_returns_404_when_no_static_file_exists(client: TestClient, tmp_path, monkeypatch):
    monkeypatch.setattr("app.routers.shortcuts._SHORTCUT_PATH", tmp_path / "missing.shortcut")
    response = client.get("/shortcuts/cqs.shortcut")
    assert response.status_code == 404


def test_download_serves_the_static_file_when_present(client: TestClient, tmp_path, monkeypatch):
    fake_bytes = b"fake-shortcut-binary-content"
    fake_path = tmp_path / "cqs.shortcut"
    fake_path.write_bytes(fake_bytes)
    monkeypatch.setattr("app.routers.shortcuts._SHORTCUT_PATH", fake_path)

    response = client.get("/shortcuts/cqs.shortcut")

    assert response.status_code == 200
    assert response.content == fake_bytes
    assert response.headers["content-type"] == "application/octet-stream"
    assert response.headers["content-disposition"] == (
        'attachment; filename="Carro Que Si.shortcut"; '
        "filename*=UTF-8''Carro%20Que%20S%C3%AD.shortcut"
    )


def test_issue_requires_a_default_list(client: TestClient):
    response = client.post("/account/api-key")

    assert response.status_code == 409
    assert response.json()["detail"] == "no_default_list"


def test_issue_creates_a_key_when_none_exists(client: TestClient, session: Session, user: User):
    client.post("/lists", json={"name": "Compra"})

    response = client.post("/account/api-key")

    assert response.status_code == 200
    body = response.json()
    assert body["created"] is True
    assert body["key"].startswith("cqs_")

    from app.services.api_keys import hash_key

    api_key = session.exec(select(ApiKey).where(ApiKey.user_id == user.id)).one()
    assert api_key.key_hash == hash_key(body["key"])


def test_issue_is_idempotent_and_never_rotates_an_existing_key(
    client: TestClient, session: Session, user: User
):
    client.post("/lists", json={"name": "Compra"})
    first = client.post("/account/api-key").json()
    stored_hash = session.exec(select(ApiKey).where(ApiKey.user_id == user.id)).one().key_hash

    second = client.post("/account/api-key").json()

    assert second["created"] is False
    assert second["key"] is None
    session.expire_all()
    assert (
        session.exec(select(ApiKey).where(ApiKey.user_id == user.id)).one().key_hash == stored_hash
    )
    assert first["key"].startswith("cqs_")


def test_regenerate_returns_the_plaintext_key_once(
    client: TestClient, session: Session, user: User
):
    response = client.post("/account/api-key/regenerate")

    assert response.status_code == 200
    body = response.json()
    assert "key" in body
    assert body["key"].startswith("cqs_")

    api_key = session.exec(select(ApiKey).where(ApiKey.user_id == user.id)).one()
    from app.services.api_keys import hash_key

    assert api_key.key_hash == hash_key(body["key"])


def test_regenerate_rotates_an_existing_key(client: TestClient, session: Session, user: User):
    first = client.post("/account/api-key/regenerate").json()
    second = client.post("/account/api-key/regenerate").json()

    assert first["key"] != second["key"]
    api_key = session.exec(select(ApiKey).where(ApiKey.user_id == user.id)).one()
    from app.services.api_keys import hash_key

    assert api_key.key_hash == hash_key(second["key"])
    stale_key_row = session.exec(
        select(ApiKey).where(ApiKey.key_hash == hash_key(first["key"]))
    ).first()
    assert stale_key_row is None


def test_regenerate_stamps_the_time_in_utc(client: TestClient):
    body = client.post("/account/api-key/regenerate").json()
    assert body["regenerated_at"].endswith("+00:00")
