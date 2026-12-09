import firebase_admin
import pytest
from firebase_admin import credentials

from app.core import firebase


@pytest.fixture
def fresh_app(monkeypatch):
    calls: list[dict] = []

    def fake_initialize_app(cred, options=None):
        calls.append({"cred": cred, "options": options})
        return object()

    monkeypatch.setattr(firebase, "_app", None)
    monkeypatch.setattr(credentials, "Certificate", lambda path: "cred")
    monkeypatch.setattr(firebase_admin, "initialize_app", fake_initialize_app)
    return calls


def test_the_app_bounds_every_http_call_so_a_hung_send_frees_its_pool_slot(fresh_app):
    firebase.get_firebase_app()

    assert fresh_app == [
        {"cred": "cred", "options": {"httpTimeout": firebase.HTTP_TIMEOUT_SECONDS}}
    ]
    assert firebase.HTTP_TIMEOUT_SECONDS == 10
