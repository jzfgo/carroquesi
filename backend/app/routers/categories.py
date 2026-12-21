from fastapi import APIRouter, Response
from sqlmodel import col, select

from app.db.models import Category
from app.dependencies import CurrentSession, CurrentUser
from app.schemas.categories import CategoryRead

router = APIRouter(prefix="/categories", tags=["categories"])

_CATEGORIES_CACHE_CONTROL = "private, max-age=86400"


def get_categories(
    current_user: CurrentUser, session: CurrentSession, response: Response
) -> list[CategoryRead]:
    response.headers["Cache-Control"] = _CATEGORIES_CACHE_CONTROL
    rows = session.exec(
        select(col(Category.id), col(Category.name_es)).order_by(col(Category.id))
    ).all()
    return [CategoryRead(id=id_, name=name) for id_, name in rows]


router.get("", response_model=list[CategoryRead])(get_categories)
