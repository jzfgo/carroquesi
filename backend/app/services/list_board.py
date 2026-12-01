from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select
from sqlmodel.sql.expression import SelectOfScalar

from app.db.models import UserListPref

BOARDS = ("kraft", "lino", "salvia", "niebla", "barro", "pizarra")


def _pref_lookup(user_id: str, list_id: str) -> SelectOfScalar[UserListPref]:
    return select(UserListPref).where(
        UserListPref.user_id == user_id, UserListPref.list_id == list_id
    )


def get_board(session: Session, user_id: str, list_id: str) -> str | None:
    pref = session.exec(_pref_lookup(user_id, list_id)).first()
    return pref.board if pref is not None else None


def _insert_guarded(
    session: Session, pref: UserListPref, lookup: SelectOfScalar[UserListPref]
) -> UserListPref:
    try:
        with session.begin_nested():
            session.add(pref)
            session.flush()
    except IntegrityError:
        winner = session.exec(lookup).first()
        if winner is None:
            raise
        return winner
    return pref


def ensure_board(session: Session, user_id: str, list_id: str) -> str:
    lookup = _pref_lookup(user_id, list_id)
    pref = session.exec(lookup).first()
    if pref is not None:
        return pref.board
    mine = session.exec(select(UserListPref.board).where(UserListPref.user_id == user_id)).all()
    used = set(mine)
    board = next((b for b in BOARDS if b not in used), BOARDS[len(mine) % len(BOARDS)])
    return _insert_guarded(
        session, UserListPref(user_id=user_id, list_id=list_id, board=board), lookup
    ).board


def set_board(session: Session, user_id: str, list_id: str, board: str) -> None:
    lookup = _pref_lookup(user_id, list_id)
    pref = session.exec(lookup).first()
    if pref is None:
        pref = _insert_guarded(
            session, UserListPref(user_id=user_id, list_id=list_id, board=board), lookup
        )
    pref.board = board
    session.add(pref)
