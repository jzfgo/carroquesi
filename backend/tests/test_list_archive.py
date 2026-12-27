from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from fastapi import HTTPException
from sqlmodel import Session, select

from app.db.models import (
    List,
    ListArchive,
    ListMember,
    PushToken,
    ReportOptOut,
    ReportRun,
    User,
    UserFeature,
)
from app.routers.lists import archive_list, set_default_list
from app.services import monthly_report
from app.services.monthly_report import run_monthly_reports
from app.services.push import recipients_for

NOV_2 = datetime(2026, 11, 2, 12, tzinfo=UTC)


@pytest.fixture(name="shared")
def shared_fixture(client, session: Session, other_user) -> str:
    list_id = client.post("/lists", json={"name": "Casa"}).json()["id"]
    session.add(ListMember(list_id=list_id, user_id=other_user.id))
    session.commit()
    return list_id


def _by_id(client) -> dict[str, dict]:
    return {lst["id"]: lst for lst in client.get("/lists").json()}


def _archive(client, list_id: str) -> None:
    assert client.put(f"/lists/{list_id}/archive").status_code == 204


def test_archiving_is_personal(client, other_client, shared):
    _archive(other_client, shared)

    assert _by_id(other_client)[shared]["archived_at"] is not None
    assert other_client.get(f"/lists/{shared}").json()["archived_at"] is not None
    assert _by_id(client)[shared]["archived_at"] is None
    assert client.get(f"/lists/{shared}").json()["archived_at"] is None


def test_archiving_and_unarchiving_leave_updated_at_alone(client, session, shared):
    before = session.get_one(List, shared).updated_at

    _archive(client, shared)
    session.expire_all()
    assert session.get_one(List, shared).updated_at == before

    assert client.delete(f"/lists/{shared}/archive").status_code == 204
    session.expire_all()
    assert session.get_one(List, shared).updated_at == before


def test_archiving_twice_keeps_the_first_date(client, shared):
    _archive(client, shared)
    first = _by_id(client)[shared]["archived_at"]
    _archive(client, shared)
    assert _by_id(client)[shared]["archived_at"] == first


def test_unarchiving_brings_back_only_that_list_and_can_repeat(client, second_list, shared):
    _archive(client, shared)
    _archive(client, second_list["id"])

    assert client.delete(f"/lists/{shared}/archive").status_code == 204
    assert client.delete(f"/lists/{shared}/archive").status_code == 204

    lists = _by_id(client)
    assert lists[shared]["archived_at"] is None
    assert lists[second_list["id"]]["archived_at"] is not None


def test_unarchiving_leaves_another_members_archive(client, other_client, shared):
    _archive(client, shared)
    _archive(other_client, shared)
    client.delete(f"/lists/{shared}/archive")
    assert _by_id(other_client)[shared]["archived_at"] is not None


def test_archiving_the_default_clears_it_and_promotes_nothing(client, shared):
    other = client.post("/lists", json={"name": "Otra"}).json()["id"]
    assert _by_id(client)[shared]["is_default"] is True

    _archive(client, shared)
    assert [lst["is_default"] for lst in _by_id(client).values()] == [False, False]

    client.delete(f"/lists/{shared}/archive")
    assert _by_id(client)[shared]["is_default"] is False
    assert client.put(f"/lists/{shared}/default").status_code == 204
    assert _by_id(client)[shared]["is_default"] is True
    assert _by_id(client)[other]["is_default"] is False


def test_archiving_another_list_keeps_the_default(client, shared):
    other = client.post("/lists", json={"name": "Otra"}).json()["id"]
    _archive(client, other)
    assert _by_id(client)[shared]["is_default"] is True


def test_archiving_leaves_another_members_default(
    client, other_client, session, other_user, shared
):
    theirs = session.exec(select(ListMember).where(ListMember.user_id == other_user.id)).one()
    theirs.is_default = True
    session.add(theirs)
    session.commit()

    _archive(client, shared)

    assert _by_id(other_client)[shared]["is_default"] is True


def test_an_archived_list_cannot_become_the_default(client, shared):
    default = client.post("/lists", json={"name": "Otra"}).json()["id"]
    client.put(f"/lists/{default}/default")
    _archive(client, shared)

    response = client.put(f"/lists/{shared}/default")

    assert response.status_code == 409
    assert response.json()["detail"] == "List is archived"
    assert _by_id(client)[default]["is_default"] is True


def test_a_list_created_with_every_other_archived_becomes_the_default(client, shared):
    _archive(client, shared)
    assert client.post("/lists", json={"name": "Nueva"}).json()["is_default"] is True


def test_a_non_member_cannot_archive(client, other_client):
    list_id = client.post("/lists", json={"name": "Privada"}).json()["id"]
    assert other_client.put(f"/lists/{list_id}/archive").status_code == 403
    assert other_client.delete(f"/lists/{list_id}/archive").status_code == 403


@pytest.mark.parametrize("write", [archive_list, set_default_list])
def test_a_membership_lost_after_the_check_writes_nothing(
    client, other_client, session, other_user, shared, write
):
    own = other_client.post("/lists", json={"name": "Suya"}).json()["id"]
    client.delete(f"/lists/{shared}/members/{other_user.id}")

    with pytest.raises(HTTPException) as refused:
        write((session.get_one(List, shared), other_user), session)
    session.commit()

    assert refused.value.status_code == 403
    assert session.exec(select(ListArchive)).all() == []
    assert _by_id(other_client)[own]["is_default"] is True


def test_the_new_owner_who_archived_gets_no_transfer_push(
    client, other_client, session, other_user, shared
):
    third = User(firebase_uid="uid-carol", display_name="Carol", email="c@example.com")
    session.add(third)
    session.commit()
    session.add(ListMember(list_id=shared, user_id=third.id))
    session.add(PushToken(user_id=other_user.id, token="bob"))
    session.add(PushToken(user_id=third.id, token="carol"))
    session.commit()
    _archive(other_client, shared)

    with patch("app.services.push.messaging.send_each_for_multicast") as send:
        send.return_value = SimpleNamespace(responses=[SimpleNamespace(success=True)])
        response = client.put(f"/lists/{shared}/owner", json={"user_id": other_user.id})

    assert response.status_code == 204
    assert [call.args[0].tokens for call in send.call_args_list] == [["carol"]]


def test_push_skips_only_the_member_who_archived(
    client, other_client, session, user, other_user, shared
):
    session.add(PushToken(user_id=user.id, token="alice"))
    session.add(PushToken(user_id=other_user.id, token="bob"))
    session.commit()
    _archive(other_client, shared)

    assert list(recipients_for(session, shared, actor_id="someone")) == [user.id]

    other_client.delete(f"/lists/{shared}/archive")
    assert set(recipients_for(session, shared, actor_id="someone")) == {user.id, other_user.id}


def test_another_list_archived_does_not_silence_this_one(client, session, user, shared):
    other = client.post("/lists", json={"name": "Otra"}).json()["id"]
    session.add(PushToken(user_id=user.id, token="alice"))
    session.commit()
    _archive(client, other)
    assert list(recipients_for(session, shared, actor_id="someone")) == [user.id]


def test_the_owner_who_archived_gets_no_report_until_unarchiving(
    client, session, user, shared, monkeypatch
):
    sent: list[str] = []
    monkeypatch.setattr(monthly_report, "mailer_ready", lambda: True)
    monkeypatch.setattr(monthly_report, "deliver", lambda report, lst, owner: sent.append(lst.id))
    session.add(UserFeature(user_id=user.id, feature="monthly_report", granted_by="test"))
    active = client.post("/lists", json={"name": "Activa"}).json()["id"]
    for list_id in (shared, active):
        lst = session.get_one(List, list_id)
        lst.created_at = datetime(2026, 9, 1, tzinfo=UTC)
        session.add(lst)
    session.commit()
    _archive(client, shared)

    run_monthly_reports(session, NOV_2)
    assert sent == [active]
    assert [run.list_id for run in session.exec(select(ReportRun)).all()] == [active]
    assert session.exec(select(ReportOptOut)).all() == []

    client.delete(f"/lists/{shared}/archive")
    run_monthly_reports(session, NOV_2)
    assert sent == [active, shared]


@pytest.mark.usefixtures("foreign_keys_enforced")
def test_leaving_forgets_the_archive(client, other_client, session, other_user, shared):
    _archive(client, shared)
    _archive(other_client, shared)

    assert client.delete(f"/lists/{shared}/members/{other_user.id}").status_code == 204
    session.add(ListMember(list_id=shared, user_id=other_user.id))
    session.commit()

    assert _by_id(other_client)[shared]["archived_at"] is None
    assert _by_id(client)[shared]["archived_at"] is not None


@pytest.mark.usefixtures("foreign_keys_enforced")
def test_a_list_someone_archived_can_be_deleted(client, other_client, session, shared):
    _archive(other_client, shared)
    assert client.delete(f"/lists/{shared}").status_code == 204
    assert session.exec(select(ListArchive)).all() == []
