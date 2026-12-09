import logging
from datetime import UTC, datetime
from typing import Annotated, Any, TypeAlias

from fastapi import Depends, Header, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from firebase_admin import auth as firebase_auth
from sqlmodel import Session, col, select

from app.core.config import get_settings
from app.core.firebase import FirebaseUnavailableError, verify_id_token
from app.db.models import ApiKey, List, ListMember, User
from app.db.session import get_session
from app.services.api_keys import hash_key
from app.services.client_day import parse_timezone
from app.services.default_list import resolve_default

logger = logging.getLogger(__name__)

bearer = HTTPBearer(auto_error=False)


def get_current_user(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
    session: Annotated[Session, Depends(get_session)],
    x_dev_user_id: Annotated[str | None, Header()] = None,
    x_dev_is_admin: Annotated[str | None, Header()] = None,
    x_api_key: Annotated[str | None, Header()] = None,
) -> User:
    user = _authenticate(session, credentials, x_dev_user_id, x_dev_is_admin, x_api_key)
    _remember_timezone(session, user, request.headers.get("x-client-timezone"))
    return user


def _remember_timezone(session: Session, user: User, header: str | None) -> None:
    zone = parse_timezone(header)
    if zone is None or user.timezone == zone.key:
        return
    user.timezone = zone.key
    session.add(user)
    session.commit()


def _authenticate(
    session: Session,
    credentials: HTTPAuthorizationCredentials | None,
    x_dev_user_id: str | None,
    x_dev_is_admin: str | None,
    x_api_key: str | None,
) -> User:
    if get_settings().dev_auth_bypass and x_dev_user_id:
        user = session.exec(select(User).where(User.firebase_uid == x_dev_user_id)).first()
        if user is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=f"Dev bypass: no user with firebase_uid={x_dev_user_id!r}",
            )
        object.__setattr__(user, "is_admin", x_dev_is_admin == "true")
        return user

    if credentials is not None:
        try:
            decoded: dict[str, Any] = verify_id_token(credentials.credentials)
        except FirebaseUnavailableError:
            logger.error("Firebase app initialisation failed", exc_info=True)
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Authentication service unavailable",
            ) from None
        except firebase_auth.CertificateFetchError:
            logger.warning("Firebase certificate fetch failed", exc_info=True)
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Authentication service unavailable",
            ) from None
        except Exception:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token"
            ) from None

        user = session.exec(select(User).where(User.firebase_uid == decoded["uid"])).first()
        if user is None:
            if get_settings().waitlist_enabled and not decoded.get("is_admin", False):
                email_clean = decoded.get("email", "").strip().lower()
                is_waitlist_approved = False
                if email_clean:
                    from app.db.waitlist_models import WaitlistSignup

                    signup = session.exec(
                        select(WaitlistSignup).where(
                            WaitlistSignup.email == email_clean,
                            col(WaitlistSignup.allowed_at).is_not(None),
                        )
                    ).first()
                    if signup:
                        is_waitlist_approved = True

                if not is_waitlist_approved:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="waitlist",
                    )
            user = User(
                firebase_uid=decoded["uid"],
                email=decoded.get("email", ""),
                display_name=decoded.get("name"),
                photo_url=decoded.get("picture"),
            )
            session.add(user)
            session.commit()
            session.refresh(user)
        object.__setattr__(user, "is_admin", decoded.get("is_admin", False))
        return user

    if x_api_key is not None:
        api_key = session.exec(select(ApiKey).where(ApiKey.key_hash == hash_key(x_api_key))).first()
        if api_key is None:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid API key")
        user = session.get(User, api_key.user_id)
        if user is None:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid API key")
        api_key.last_used_at = datetime.now(UTC)
        session.commit()
        object.__setattr__(user, "is_admin", False)
        return user

    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")


CurrentUser: TypeAlias = Annotated[User, Depends(get_current_user)]
CurrentSession: TypeAlias = Annotated[Session, Depends(get_session)]


def require_member(
    list_id: str,
    current_user: CurrentUser,
    session: CurrentSession,
) -> tuple[List, User]:
    lst = session.get(List, list_id)
    if lst is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="List not found")
    membership = session.exec(
        select(ListMember).where(
            ListMember.list_id == list_id, ListMember.user_id == current_user.id
        )
    ).first()
    if membership is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not a member")
    return lst, current_user


def require_owner(
    list_id: str,
    current_user: CurrentUser,
    session: CurrentSession,
) -> tuple[List, User]:
    lst = session.get(List, list_id)
    if lst is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="List not found")
    if lst.owner_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not the owner")
    return lst, current_user


def require_member_or_default(
    list_id: str,
    current_user: CurrentUser,
    session: CurrentSession,
) -> tuple[List, User]:
    if list_id != "default":
        return require_member(list_id, current_user, session)
    lst = resolve_default(session, current_user.id)
    if lst is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No default list — create or join a list, or mark one as default",
        )
    return lst, current_user


MemberDep: TypeAlias = Annotated[tuple[List, User], Depends(require_member)]
MemberOrDefaultDep: TypeAlias = Annotated[tuple[List, User], Depends(require_member_or_default)]
OwnerDep: TypeAlias = Annotated[tuple[List, User], Depends(require_owner)]


def require_admin(current_user: CurrentUser) -> User:
    if not getattr(current_user, "is_admin", False):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin required")
    return current_user


AdminUser: TypeAlias = Annotated[User, Depends(require_admin)]
