from __future__ import annotations

import logging
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor, wait
from dataclasses import dataclass, field
from datetime import datetime

from firebase_admin import messaging
from sqlalchemy import and_, func, or_
from sqlmodel import Session, col, select

from app.db.models import List, ListArchive, ListItem, ListMember, PushToken, User

logger = logging.getLogger(__name__)

MULTICAST_BATCH_SIZE = 500

SEND_TIMEOUT_SECONDS = 2.5
MAX_CONCURRENT_SENDS = 8

_send_pool = ThreadPoolExecutor(max_workers=MAX_CONCURRENT_SENDS, thread_name_prefix="push-send")


@dataclass
class Recipient:
    user_id: str
    watermark: datetime
    tokens: list[str] = field(default_factory=list)


def watermark_for(member: ListMember) -> datetime:
    return member.last_seen_at or member.created_at


def recipients_for(session: Session, list_id: str, actor_id: str) -> dict[str, Recipient]:
    rows = session.exec(
        select(ListMember, PushToken)
        .join(PushToken, col(PushToken.user_id) == ListMember.user_id)
        .where(
            ListMember.list_id == list_id,
            ListMember.user_id != actor_id,
            col(ListMember.user_id).not_in(
                select(ListArchive.user_id).where(ListArchive.list_id == list_id)
            ),
        )
    ).all()

    recipients: dict[str, Recipient] = {}
    for member, token in rows:
        entry = recipients.setdefault(
            member.user_id,
            Recipient(user_id=member.user_id, watermark=watermark_for(member)),
        )
        entry.tokens.append(token.token)
    return recipients


def unseen_count_for(session: Session, list_id: str, recipient_id: str, watermark: datetime) -> int:
    return session.exec(
        select(func.count())
        .select_from(ListItem)
        .where(
            ListItem.list_id == list_id,
            or_(
                and_(col(ListItem.created_at) > watermark, col(ListItem.added_by) != recipient_id),
                and_(
                    col(ListItem.purchased_at) > watermark,
                    col(ListItem.purchased_by).is_distinct_from(recipient_id),
                ),
            ),
        )
    ).one()


def _build_message(
    tokens: list[str], lst: List, actor: User, event: str, item_name: str, count: int
) -> messaging.MulticastMessage:
    return messaging.MulticastMessage(
        tokens=tokens,
        data={
            "list_id": lst.id,
            "list_name": lst.name,
            "actor_name": actor.display_name or "Alguien",
            "event": event,
            "item_name": item_name,
            "unseen_count": str(count),
        },
    )


def _is_dead_token(exc: Exception | None) -> bool:
    return isinstance(exc, messaging.UnregisteredError | messaging.SenderIdMismatchError)


def _payloads_for(
    session: Session,
    lst: List,
    actor: User,
    recipients: dict[str, Recipient],
    event_for: Callable[[str], str],
    item_name: str,
) -> list[tuple[list[str], messaging.MulticastMessage]]:
    payloads: list[tuple[list[str], messaging.MulticastMessage]] = []
    for recipient in recipients.values():
        event = event_for(recipient.user_id)
        count = unseen_count_for(session, lst.id, recipient.user_id, recipient.watermark)
        for i in range(0, len(recipient.tokens), MULTICAST_BATCH_SIZE):
            batch = recipient.tokens[i : i + MULTICAST_BATCH_SIZE]
            payloads.append((batch, _build_message(batch, lst, actor, event, item_name, count)))
    return payloads


def _send_and_prune(
    session: Session, lst: List, payloads: list[tuple[list[str], messaging.MulticastMessage]]
) -> None:
    dead: list[str] = []
    futures = {
        _send_pool.submit(messaging.send_each_for_multicast, msg): batch for batch, msg in payloads
    }
    done, pending = wait(futures, timeout=SEND_TIMEOUT_SECONDS)
    for future in pending:
        future.cancel()
        logger.warning("push send timed out for list %s", lst.id)
    for future in done:
        batch = futures[future]
        try:
            result = future.result()
        except Exception:
            logger.exception("push send failed for list %s", lst.id)
            continue
        for token, response in zip(batch, result.responses, strict=True):
            if not response.success and _is_dead_token(response.exception):
                dead.append(token)

    if dead:
        for row in session.exec(select(PushToken).where(col(PushToken.token).in_(dead))).all():
            session.delete(row)
        session.commit()


def notify_list_change(
    session: Session, lst: List, actor: User, event: str, item_name: str
) -> None:
    try:
        recipients = recipients_for(session, lst.id, actor_id=actor.id)
        if not recipients:
            return
        payloads = _payloads_for(session, lst, actor, recipients, lambda _: event, item_name)
        _send_and_prune(session, lst, payloads)
    except Exception:
        session.rollback()
        logger.exception("push notification failed for list %s", lst.id)


def notify_ownership_change(session: Session, lst: List, actor: User, new_owner_id: str) -> None:
    try:
        recipients = recipients_for(session, lst.id, actor_id=actor.id)
        if not recipients:
            return

        def event_for(user_id: str) -> str:
            return "ownership_transferred" if user_id == new_owner_id else "owner_changed"

        payloads = _payloads_for(session, lst, actor, recipients, event_for, item_name="")
        _send_and_prune(session, lst, payloads)
    except Exception:
        session.rollback()
        logger.exception("push notification failed for list %s", lst.id)
