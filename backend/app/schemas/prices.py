from datetime import datetime
from typing import Literal

from pydantic import BaseModel

from app.schemas.categories import CategoryRead
from app.schemas.items import PackFormat


class PriceHistoryEntry(BaseModel):
    item_id: str
    name: str
    brand: str | None
    own: bool
    amount: float | None
    price_per: Literal["KILOGRAM"] | None
    store: str | None
    purchased_at: datetime | None = None
    quantity: str | None = None
    is_sin_precio: bool = False
    reduced: bool = False
    price_before: float | None = None
    pack: PackFormat | None = None


class PriceHistoryResponse(BaseModel):
    entries: list[PriceHistoryEntry]
    category: CategoryRead | None
    store_order: list[str]
