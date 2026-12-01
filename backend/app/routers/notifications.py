from datetime import UTC, datetime

from fastapi import APIRouter, Response, status
from sqlalchemy.exc import IntegrityError
from sqlmodel import select

from app.db.models import ListMember, PushToken
from app.dependencies import CurrentSession, CurrentUser, MemberDep
from app.schemas.notifications import PushTokenBody

router = APIRouter(prefix="/notifications", tags=["notifications"])
list_seen_router = APIRouter(prefix="/lists", tags=["notifications"])


def _now() -> datetime:
    return datetime.now(UTC)


def _claim(token_row: PushToken, user_id: str) -> None:
    token_row.user_id = user_id
    token_row.last_registered_at = _now()


def register_token(body: PushTokenBody, session: CurrentSession, current_user: CurrentUser):
    existing = session.exec(select(PushToken).where(PushToken.token == body.token)).first()
    if existing is not None:
        _claim(existing, current_user.id)
        session.commit()
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    session.add(PushToken(user_id=current_user.id, token=body.token))
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        winner = session.exec(select(PushToken).where(PushToken.token == body.token)).first()
        if winner is None:
            raise
        _claim(winner, current_user.id)
        session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


router.post("/tokens", status_code=status.HTTP_204_NO_CONTENT)(register_token)


def unregister_token(body: PushTokenBody, session: CurrentSession, current_user: CurrentUser):
    existing = session.exec(
        select(PushToken).where(PushToken.token == body.token, PushToken.user_id == current_user.id)
    ).first()
    if existing is not None:
        session.delete(existing)
        session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


router.delete("/tokens", status_code=status.HTTP_204_NO_CONTENT)(unregister_token)


def mark_list_seen(list_and_user: MemberDep, session: CurrentSession):
    lst, current_user = list_and_user
    membership = session.exec(
        select(ListMember).where(
            ListMember.list_id == lst.id, ListMember.user_id == current_user.id
        )
    ).one()
    membership.last_seen_at = _now()
    session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


list_seen_router.post("/{list_id}/seen", status_code=status.HTTP_204_NO_CONTENT)(mark_list_seen)
