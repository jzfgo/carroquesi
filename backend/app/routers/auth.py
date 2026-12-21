from datetime import UTC, datetime

from fastapi import APIRouter

from app.dependencies import CurrentSession, CurrentUser
from app.schemas.auth import ClassifyConsentUpdate, ReceiptConsentUpdate, UserRead
from app.services import feature_flags

router = APIRouter(prefix="/auth", tags=["auth"])
users_router = APIRouter(tags=["users"])


def _user_read(user, session) -> UserRead:
    return UserRead(
        id=user.id,
        email=user.email,
        display_name=user.display_name,
        photo_url=user.photo_url,
        features=feature_flags.get_enabled_flags(user.id, session),
        receipt_consent=user.receipt_consent,
        classify_consent=user.classify_consent,
    )


def sync_user(current_user: CurrentUser, session: CurrentSession):
    return _user_read(current_user, session)


router.post("/sync", response_model=UserRead)(sync_user)


def get_me(current_user: CurrentUser, session: CurrentSession):
    return _user_read(current_user, session)


users_router.get("/users/me", response_model=UserRead)(get_me)


def set_receipt_consent(
    body: ReceiptConsentUpdate, current_user: CurrentUser, session: CurrentSession
):
    current_user.receipt_consent = body.consent
    current_user.receipt_consent_at = datetime.now(UTC)
    session.add(current_user)
    session.commit()
    session.refresh(current_user)
    return _user_read(current_user, session)


users_router.put(
    "/users/me/receipt-consent",
    response_model=UserRead,
    description=(
        "Records the user's receipt-scanning decision. Sending the same decision "
        "again is fine: the timestamp moves to the latest one."
    ),
)(set_receipt_consent)


def set_classify_consent(
    body: ClassifyConsentUpdate, current_user: CurrentUser, session: CurrentSession
):
    current_user.classify_consent = body.consent
    current_user.classify_consent_at = datetime.now(UTC)
    session.add(current_user)
    session.commit()
    session.refresh(current_user)
    return _user_read(current_user, session)


users_router.put(
    "/users/me/classify-consent",
    response_model=UserRead,
    description=(
        "Records the user's decision on sending the product names of the lists they own "
        "to the AI that guesses their categories. It covers every product of those lists, "
        "also the ones other members added. Sending the same decision again is fine: the "
        "timestamp moves to the latest one. A decline stops future runs and keeps the "
        "guesses already stored."
    ),
)(set_classify_consent)
