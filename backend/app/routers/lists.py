import logging
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Header, HTTPException, Response, status
from sqlalchemy import delete, func
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, col, select

from app.db.models import (
    ChainArticleMapping,
    List,
    ListArchive,
    ListChange,
    ListInvite,
    ListItem,
    ListMember,
    ListProduct,
    ListStore,
    Purchase,
    ReceiptScan,
    ReportOptOut,
    ReportRun,
    User,
)
from app.dependencies import CurrentSession, CurrentUser, MemberDep, OwnerDep
from app.schemas.lists import (
    ListCreate,
    ListMemberBrief,
    ListRead,
    ListUpdate,
    ReportPref,
)
from app.services import feature_flags, list_archive, receipt_storage
from app.services.default_list import ensure_default, set_default
from app.services.public_name import public_name
from app.services.report_opt_out import is_opted_out, opt_in, opt_out
from app.services.trips import in_cart_predicate, in_scope_predicate

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/lists", tags=["lists"])


def _bump(lst: List, session: Session) -> None:
    lst.updated_at = datetime.now(UTC)
    session.add(lst)


def _read_with_default(lst: List, session: Session, user_id: str) -> ListRead:
    membership = session.exec(
        select(ListMember).where(ListMember.list_id == lst.id, ListMember.user_id == user_id)
    ).first()
    return ListRead(
        **lst.model_dump(),
        is_default=bool(membership and membership.is_default),
        archived_at=list_archive.archived_at(session, user_id, lst.id),
    )


def get_lists(current_user: CurrentUser, session: CurrentSession):
    memberships = session.exec(
        select(ListMember).where(ListMember.user_id == current_user.id)
    ).all()
    list_ids = [m.list_id for m in memberships]
    default_list_ids = {m.list_id for m in memberships if m.is_default}

    if not list_ids:
        return []

    archived = list_archive.archived_at_by_list(session, current_user.id)

    lists = session.exec(
        select(List).where(col(List.id).in_(list_ids)).order_by(col(List.updated_at).desc())
    ).all()

    now = datetime.now(UTC)
    in_cart = in_cart_predicate(now)
    in_scope = in_scope_predicate(now)

    count_stmt = (
        select(
            ListItem.list_id,
            func.count(col(ListItem.id)).filter(in_scope).label("item_count"),
            func.count(col(ListItem.id)).filter(in_cart).label("purchased_count"),
            func.count(col(ListItem.id)).filter(in_cart).label("cart_count"),
        )
        .outerjoin(Purchase, col(ListItem.purchase_id) == Purchase.id)
        .where(col(ListItem.list_id).in_(list_ids))
        .group_by(ListItem.list_id)
    )
    count_rows = session.exec(count_stmt).all()
    counts = {
        list_id: (item_count, purchased_count, cart_count)
        for list_id, item_count, purchased_count, cart_count in count_rows
    }

    member_rows = session.exec(
        select(ListMember.list_id, ListMember.user_id, User.display_name, User.email)
        .join(User, col(User.id) == ListMember.user_id)
        .where(col(ListMember.list_id).in_(list_ids))
    ).all()
    members_by_list: dict[str, list[ListMemberBrief]] = {}
    for list_id, user_id, display_name, email in member_rows:
        members_by_list.setdefault(list_id, []).append(
            ListMemberBrief(
                user_id=user_id,
                display_name=public_name(display_name, email),
            )
        )

    return [
        ListRead(
            **lst.model_dump(),
            item_count=counts.get(lst.id, (0, 0, 0))[0],
            purchased_count=counts.get(lst.id, (0, 0, 0))[1],
            cart_count=counts.get(lst.id, (0, 0, 0))[2],
            members=members_by_list.get(lst.id, []),
            is_default=lst.id in default_list_ids,
            archived_at=archived.get(lst.id),
        )
        for lst in lists
    ]


router.get("", response_model=list[ListRead])(get_lists)


def create_list(
    body: ListCreate,
    current_user: CurrentUser,
    session: CurrentSession,
    response: Response,
    idempotency_key: Annotated[str | None, Header(max_length=64)] = None,
):
    if idempotency_key is not None:
        earlier = _list_by_create_key(session, current_user.id, idempotency_key)
        if earlier is not None:
            response.status_code = status.HTTP_200_OK
            return _read_with_default(earlier, session, current_user.id)

    lst = List(
        name=body.name,
        emoji=body.emoji,
        owner_id=current_user.id,
        create_key=idempotency_key,
    )
    session.add(lst)
    try:
        session.flush()
    except IntegrityError:
        session.rollback()
        if idempotency_key is None:
            raise
        winner = _list_by_create_key(session, current_user.id, idempotency_key)
        if winner is None:
            raise
        response.status_code = status.HTTP_200_OK
        return _read_with_default(winner, session, current_user.id)
    member = ListMember(list_id=lst.id, user_id=current_user.id)
    session.add(member)
    ensure_default(session, member)
    session.commit()
    session.refresh(lst)
    session.refresh(member)
    return ListRead(**lst.model_dump(), is_default=member.is_default)


router.post("", response_model=ListRead, status_code=status.HTTP_201_CREATED)(create_list)


def _list_by_create_key(session: Session, owner_id: str, key: str) -> List | None:
    return session.exec(
        select(List).where(List.owner_id == owner_id, List.create_key == key)
    ).first()


def get_list(list_and_user: MemberDep, session: CurrentSession):
    lst, current_user = list_and_user
    return _read_with_default(lst, session, current_user.id)


router.get("/{list_id}", response_model=ListRead)(get_list)


def update_list(
    body: ListUpdate,
    list_and_user: OwnerDep,
    session: CurrentSession,
):
    lst, current_user = list_and_user
    if body.name is not None:
        lst.name = body.name
    if "emoji" in body.model_fields_set:
        lst.emoji = body.emoji
    _bump(lst, session)
    session.commit()
    session.refresh(lst)
    return _read_with_default(lst, session, current_user.id)


router.patch("/{list_id}", response_model=ListRead)(update_list)


def _lock_membership(session: Session, user_id: str, list_id: str) -> None:
    if not list_archive.lock_membership(session, user_id, list_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not a member")


def set_default_list(
    list_and_user: MemberDep,
    session: CurrentSession,
):
    lst, current_user = list_and_user
    _lock_membership(session, current_user.id, lst.id)
    if list_archive.archived_at(session, current_user.id, lst.id) is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="List is archived")
    set_default(session, current_user.id, lst.id)
    session.commit()


router.put("/{list_id}/default", status_code=status.HTTP_204_NO_CONTENT)(set_default_list)


def archive_list(list_and_user: MemberDep, session: CurrentSession):
    lst, current_user = list_and_user
    _lock_membership(session, current_user.id, lst.id)
    list_archive.archive(session, current_user.id, lst.id)
    session.commit()


router.put(
    "/{list_id}/archive",
    status_code=status.HTTP_204_NO_CONTENT,
    description=(
        "Archives the list for the caller only: no other member sees a change. "
        "If it was the caller's default list, it stops being it and no other list takes its place. "
        "Safe to repeat: a second call keeps the first date."
    ),
)(archive_list)


def unarchive_list(list_and_user: MemberDep, session: CurrentSession):
    lst, current_user = list_and_user
    list_archive.unarchive(session, current_user.id, lst.id)
    session.commit()


router.delete(
    "/{list_id}/archive",
    status_code=status.HTTP_204_NO_CONTENT,
    description=(
        "Brings the list back for the caller. It does not become the default again. "
        "Safe to repeat, and on a list that is not archived."
    ),
)(unarchive_list)


def get_report_pref(list_and_user: OwnerDep, session: CurrentSession):
    lst, current_user = list_and_user
    _require_report_flag(current_user.id, session)
    return ReportPref(enabled=not is_opted_out(session, current_user.id, lst.id))


router.get("/{list_id}/prefs/report", response_model=ReportPref)(get_report_pref)


def set_report_pref(body: ReportPref, list_and_user: OwnerDep, session: CurrentSession):
    lst, current_user = list_and_user
    _require_report_flag(current_user.id, session)
    if body.enabled:
        opt_in(session, current_user.id, lst.id)
    else:
        opt_out(session, current_user.id, lst.id)


router.put("/{list_id}/prefs/report", status_code=status.HTTP_204_NO_CONTENT)(set_report_pref)


def _require_report_flag(user_id: str, session: Session) -> None:
    if not feature_flags.is_enabled(user_id, "monthly_report", session):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="monthly_report feature not enabled",
        )


def delete_list(
    list_and_user: OwnerDep,
    session: CurrentSession,
):
    lst, _ = list_and_user
    list_id = lst.id
    for item in session.exec(select(ListItem).where(ListItem.list_id == lst.id)).all():
        session.delete(item)
    for member in session.exec(select(ListMember).where(ListMember.list_id == lst.id)).all():
        session.delete(member)
    for invite in session.exec(select(ListInvite).where(ListInvite.list_id == lst.id)).all():
        session.delete(invite)
    for scan in session.exec(select(ReceiptScan).where(ReceiptScan.list_id == lst.id)).all():
        session.delete(scan)
    for run in session.exec(select(ReportRun).where(ReportRun.list_id == lst.id)).all():
        session.delete(run)
    for row in session.exec(select(ListArchive).where(ListArchive.list_id == lst.id)).all():
        session.delete(row)
    for row in session.exec(select(ReportOptOut).where(ReportOptOut.list_id == lst.id)).all():
        session.delete(row)
    articles = select(ChainArticleMapping).where(ChainArticleMapping.list_id == lst.id)
    for row in session.exec(articles).all():
        session.delete(row)
    for row in session.exec(select(ListProduct).where(ListProduct.list_id == lst.id)).all():
        session.delete(row)
    session.exec(delete(ListChange).where(col(ListChange.list_id) == lst.id))
    session.flush()
    for trip in session.exec(select(Purchase).where(Purchase.list_id == lst.id)).all():
        session.delete(trip)
    for store in session.exec(select(ListStore).where(ListStore.list_id == lst.id)).all():
        session.delete(store)
    session.flush()
    session.delete(lst)
    session.commit()
    try:
        receipt_storage.delete_list_receipts(list_id)
    except Exception:
        logger.exception("Failed to delete receipt objects for list %s", list_id)


router.delete("/{list_id}", status_code=status.HTTP_204_NO_CONTENT)(delete_list)
