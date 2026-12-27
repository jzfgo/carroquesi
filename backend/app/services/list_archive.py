from datetime import datetime

from sqlalchemy import update
from sqlmodel import Session, col, delete, select

from app.db.models import ListArchive, ListMember


def lock_membership(session: Session, user_id: str, list_id: str) -> None:
    session.exec(
        select(ListMember.id)
        .where(ListMember.user_id == user_id, ListMember.list_id == list_id)
        .with_for_update()
    ).all()


def archived_at_by_list(session: Session, user_id: str) -> dict[str, datetime]:
    rows = session.exec(select(ListArchive).where(ListArchive.user_id == user_id)).all()
    return {row.list_id: row.archived_at for row in rows}


def archived_at(session: Session, user_id: str, list_id: str) -> datetime | None:
    return session.exec(
        select(ListArchive.archived_at).where(
            ListArchive.user_id == user_id, ListArchive.list_id == list_id
        )
    ).first()


def archive(session: Session, user_id: str, list_id: str) -> None:
    lock_membership(session, user_id, list_id)
    if archived_at(session, user_id, list_id) is None:
        session.add(ListArchive(user_id=user_id, list_id=list_id))
    session.exec(
        update(ListMember)
        .where(col(ListMember.user_id) == user_id, col(ListMember.list_id) == list_id)
        .values(is_default=False)
    )


def unarchive(session: Session, user_id: str, list_id: str) -> None:
    session.exec(
        delete(ListArchive).where(
            col(ListArchive.user_id) == user_id, col(ListArchive.list_id) == list_id
        )
    )
