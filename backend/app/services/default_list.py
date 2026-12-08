from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, col, select

from app.db.models import List, ListMember


def has_default(session: Session, user_id: str) -> bool:
    return (
        session.exec(
            select(ListMember.id).where(
                ListMember.user_id == user_id, col(ListMember.is_default).is_(True)
            )
        ).first()
        is not None
    )


def ensure_default(session: Session, membership: ListMember) -> None:
    if has_default(session, membership.user_id):
        return
    session.add(membership)
    session.flush()
    try:
        with session.begin_nested():
            membership.is_default = True
            session.flush()
    except IntegrityError:
        if not has_default(session, membership.user_id):
            raise


def set_default(session: Session, user_id: str, list_id: str) -> None:
    mine = col(ListMember.user_id) == user_id
    session.exec(update(ListMember).where(mine).values(is_default=False))
    session.exec(
        update(ListMember).where(mine, col(ListMember.list_id) == list_id).values(is_default=True)
    )


def resolve_default(session: Session, user_id: str) -> List | None:
    return session.exec(
        select(List)
        .join(ListMember, col(ListMember.list_id) == List.id)
        .where(ListMember.user_id == user_id, col(ListMember.is_default).is_(True))
    ).first()


def backfill_all_defaults(session: Session) -> int:
    user_ids = session.exec(select(ListMember.user_id).distinct()).all()
    assigned = 0
    for user_id in user_ids:
        if has_default(session, user_id):
            continue
        lst = session.exec(
            select(List)
            .join(ListMember, col(ListMember.list_id) == List.id)
            .where(ListMember.user_id == user_id)
            .order_by(col(List.updated_at).desc(), col(List.id).desc())
        ).first()
        if lst is None:
            continue
        set_default(session, user_id, lst.id)
        assigned += 1
    return assigned
