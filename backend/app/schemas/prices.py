from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.categories import CategoryRead
from app.schemas.items import PackFormat


class PriceCreate(BaseModel):
    amount: float = Field(gt=0)
    price_per: Literal["KILOGRAM"] | None = None
    store: str | None = None


class PriceEntry(BaseModel):
    amount: float | None
    price_per: Literal["KILOGRAM"] | None
    store: str | None
    purchased_at: datetime | None = None
    quantity: str | None = None
    is_sin_precio: bool = False
    reduced: bool = False
    price_before: float | None = None
    pack: PackFormat | None = None


class PriceHistoryEntry(PriceEntry):
    name: str
    brand: str | None
    own: bool


class PriceHistoryResponse(BaseModel):
    entries: list[PriceHistoryEntry]
    category: CategoryRead | None
    store_order: list[str]
