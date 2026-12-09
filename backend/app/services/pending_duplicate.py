from sqlalchemy import or_
from sqlmodel import Session, col, select

from app.db.models import ListItem
from app.services.fold import fold_name


def find_pending_duplicate(
    session: Session, list_id: str, name: str, ean: str | None
) -> ListItem | None:
    same_product = col(ListItem.name_folded) == fold_name(name)
    if ean is not None:
        same_product = or_(same_product, col(ListItem.ean) == ean)
    return session.exec(
        select(ListItem).where(
            ListItem.list_id == list_id, col(ListItem.purchased_at).is_(None), same_product
        )
    ).first()
