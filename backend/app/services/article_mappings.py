from datetime import datetime

from sqlmodel import Session, select

from app.chains.registry import GENERIC, profile_for
from app.db.models import ChainArticleMapping


def remember_article(
    session: Session,
    *,
    list_id: str,
    store: str | None,
    article: str,
    item_name: str,
    item_brand: str | None,
    user_id: str,
    now: datetime,
) -> None:
    if store is None:
        return
    profile = profile_for(store)
    if profile is GENERIC:
        return
    chain = profile.key
    row = session.exec(
        select(ChainArticleMapping).where(
            ChainArticleMapping.list_id == list_id,
            ChainArticleMapping.chain == chain,
            ChainArticleMapping.article == article,
        )
    ).first()
    if row is None:
        row = ChainArticleMapping(
            list_id=list_id,
            chain=chain,
            article=article,
            item_name=item_name,
            item_brand=item_brand,
            confirmed_by=user_id,
            created_at=now,
            updated_at=now,
        )
    else:
        row.item_name = item_name
        row.item_brand = item_brand
        row.confirmed_by = user_id
        row.use_count += 1
        row.updated_at = now
    session.add(row)
