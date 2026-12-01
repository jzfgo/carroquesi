from datetime import UTC, datetime
from pathlib import Path

from fastapi import APIRouter, HTTPException, Response, status
from sqlmodel import select

from app.db.models import ApiKey
from app.dependencies import CurrentSession, CurrentUser
from app.services.api_keys import generate_key, hash_key
from app.services.default_list import has_default

router = APIRouter(tags=["shortcuts"])

_SHORTCUT_PATH = Path(__file__).resolve().parent.parent / "static" / "cqs.shortcut"


def download_shortcut() -> Response:
    if not _SHORTCUT_PATH.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Shortcut not available")
    return Response(
        content=_SHORTCUT_PATH.read_bytes(),
        media_type="application/octet-stream",
        headers={
            "Content-Disposition": (
                'attachment; filename="Carro Que Si.shortcut"; '
                "filename*=UTF-8''Carro%20Que%20S%C3%AD.shortcut"
            )
        },
    )


router.get("/shortcuts/cqs.shortcut")(download_shortcut)


def issue_api_key(current_user: CurrentUser, session: CurrentSession) -> dict:
    if not has_default(session, current_user.id):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="no_default_list")
    existing = session.exec(select(ApiKey).where(ApiKey.user_id == current_user.id)).first()
    if existing is not None:
        return {"key": None, "created": False}
    plaintext = generate_key()
    session.add(ApiKey(user_id=current_user.id, key_hash=hash_key(plaintext)))
    session.commit()
    return {"key": plaintext, "created": True}


router.post(
    "/account/api-key",
    description=(
        "Issues a key only when the user has none, and never rotates one. "
        "When a key already exists it answers key=null, because the stored hash "
        "cannot be shown again. Rotation goes through /account/api-key/regenerate. "
        "Answers 409 no_default_list when the user has no default list."
    ),
)(issue_api_key)


def regenerate_api_key(current_user: CurrentUser, session: CurrentSession) -> dict:
    plaintext = generate_key()
    api_key = session.exec(select(ApiKey).where(ApiKey.user_id == current_user.id)).first()
    if api_key is None:
        api_key = ApiKey(user_id=current_user.id, key_hash="")
    api_key.key_hash = hash_key(plaintext)
    api_key.last_used_at = None
    session.add(api_key)
    session.commit()
    return {
        "key": plaintext,
        "regenerated_at": datetime.now(UTC).isoformat(),
    }


router.post("/account/api-key/regenerate")(regenerate_api_key)
