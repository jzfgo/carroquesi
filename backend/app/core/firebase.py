from pathlib import Path

import firebase_admin
from firebase_admin import auth, credentials

from app.core.config import get_settings

HTTP_TIMEOUT_SECONDS = 10

_app: firebase_admin.App | None = None


class FirebaseUnavailableError(RuntimeError):
    pass


def get_firebase_app() -> firebase_admin.App:
    global _app
    if _app is None:
        try:
            cred = credentials.Certificate(
                Path(get_settings().firebase_credentials_path).expanduser()
            )
            _app = firebase_admin.initialize_app(
                cred, options={"httpTimeout": HTTP_TIMEOUT_SECONDS}
            )
        except Exception as error:
            raise FirebaseUnavailableError("Firebase app could not be initialised") from error
    return _app


def verify_id_token(id_token: str) -> dict:
    get_firebase_app()
    return auth.verify_id_token(id_token)
