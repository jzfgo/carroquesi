from fastapi import APIRouter, HTTPException
from sqlalchemy.exc import IntegrityError
from sqlmodel import col, select

from app.db.waitlist_models import WaitlistSignup
from app.dependencies import AdminUser, CurrentSession
from app.schemas.waitlist import WaitlistSignupCreate, WaitlistSignupRead
from app.services.admin_notifications import notify_waitlist_signup

router = APIRouter(prefix="/waitlist", tags=["waitlist"])


def signup(
    body: WaitlistSignupCreate,
    session: CurrentSession,
):
    email_clean = body.email.strip().lower()
    existing = session.exec(
        select(WaitlistSignup).where(WaitlistSignup.email == email_clean)
    ).first()
    if existing:
        if body.invite_token and not existing.invite_token:
            existing.invite_token = body.invite_token
            session.add(existing)
            session.commit()
            session.refresh(existing)
            response = WaitlistSignupRead.model_validate(existing)
            notify_waitlist_signup(session, existing, invite_added=True)
            return response
        return existing

    new_signup = WaitlistSignup(email=email_clean, invite_token=body.invite_token)
    session.add(new_signup)
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        existing = session.exec(
            select(WaitlistSignup).where(WaitlistSignup.email == email_clean)
        ).first()
        if existing:
            return existing
        raise HTTPException(status_code=503, detail="Database write error") from None

    session.refresh(new_signup)
    response = WaitlistSignupRead.model_validate(new_signup)
    notify_waitlist_signup(session, new_signup)
    return response


router.post("", response_model=WaitlistSignupRead)(signup)


def list_signups(
    current_admin: AdminUser,
    session: CurrentSession,
):
    return session.exec(
        select(WaitlistSignup).order_by(col(WaitlistSignup.created_at).desc())
    ).all()


router.get("/signups", response_model=list[WaitlistSignupRead])(list_signups)
