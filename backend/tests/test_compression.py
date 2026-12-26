import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import app


@pytest.fixture(name="api")
def api_fixture() -> TestClient:
    return TestClient(app)


def test_large_response_is_compressed_for_a_client_that_accepts_gzip(api: TestClient):
    plain = api.get("/openapi.json", headers={"Accept-Encoding": "identity"})
    zipped = api.get("/openapi.json", headers={"Accept-Encoding": "gzip"})

    assert zipped.headers["content-encoding"] == "gzip"
    assert int(zipped.headers["content-length"]) < len(plain.content) / 4
    assert zipped.json() == plain.json()


def test_client_that_does_not_accept_gzip_gets_plain_json(api: TestClient):
    response = api.get("/openapi.json", headers={"Accept-Encoding": "identity"})

    assert "content-encoding" not in response.headers
    assert response.json()["info"]["title"] == "CarroQueSí API"


def test_compressed_response_keeps_the_cors_headers(api: TestClient):
    origin = get_settings().allowed_origins[0]
    response = api.get("/openapi.json", headers={"Accept-Encoding": "gzip", "Origin": origin})

    assert response.headers["content-encoding"] == "gzip"
    assert response.headers["access-control-allow-origin"] == origin
    assert "Accept-Encoding" in response.headers["vary"]


def test_small_response_is_not_compressed(api: TestClient):
    response = api.get("/health", headers={"Accept-Encoding": "gzip"})

    assert response.status_code == 200
    assert "content-encoding" not in response.headers
