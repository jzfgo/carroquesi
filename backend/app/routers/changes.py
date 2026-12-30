from fastapi import APIRouter

from app.dependencies import CurrentSession, MemberDep
from app.schemas.changes import ListChangesRead
from app.services.list_sync import read_changes

router = APIRouter(prefix="/lists/{list_id}/changes", tags=["changes"])


def get_changes(list_and_user: MemberDep, session: CurrentSession, since: str | None = None):
    lst, _ = list_and_user
    return read_changes(session, lst, since)


router.get(
    "",
    response_model=ListChangesRead,
    description=(
        "What changed in the list since a cursor: the current state of each changed row, once, "
        "and the ids of the deleted ones. Without `since`, or with a cursor the server no longer "
        "knows, it answers the whole list with `full` true. A row can come again with no change."
    ),
)(get_changes)
