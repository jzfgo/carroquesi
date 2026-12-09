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


@pytest.mark.parametrize("error", [FileNotFoundError("no file"), ValueError("bad json")])
def test_a_broken_credentials_file_is_reported_as_unavailable_and_not_cached(monkeypatch, error):
    def broken_certificate(path):
        raise error

    monkeypatch.setattr(firebase, "_app", None)
    monkeypatch.setattr(credentials, "Certificate", broken_certificate)

    with pytest.raises(firebase.FirebaseUnavailableError) as raised:
        firebase.get_firebase_app()

    assert raised.value.__cause__ is error
    assert firebase._app is None


def test_a_failing_app_initialisation_is_reported_as_unavailable_and_not_cached(monkeypatch):
    error = ValueError("The default Firebase app already exists.")

    def failing_initialize_app(cred, options=None):
        raise error

    monkeypatch.setattr(firebase, "_app", None)
    monkeypatch.setattr(credentials, "Certificate", lambda path: "cred")
    monkeypatch.setattr(firebase_admin, "initialize_app", failing_initialize_app)

    with pytest.raises(firebase.FirebaseUnavailableError) as raised:
        firebase.get_firebase_app()

    assert raised.value.__cause__ is error
    assert firebase._app is None
