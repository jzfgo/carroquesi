from datetime import date as date_cls
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.chains import ArticleCode
from app.schemas.items import ITEM_BRAND_MAX_LENGTH, ITEM_NAME_MAX_LENGTH, ItemRead, PackFormat
from app.schemas.stores import STORE_NAME_MAX_LENGTH


class PurchaseLine(BaseModel):
    item_id: str
    price: float | None = None
    price_per: Literal["KILOGRAM"] | None = None
    quantity: str | None = None
    name: str | None = Field(default=None, min_length=1, max_length=ITEM_NAME_MAX_LENGTH)
    brand: str | None = Field(default=None, max_length=ITEM_BRAND_MAX_LENGTH)
    article: ArticleCode | None = None
    reduced: bool = False
    price_before: float | None = None
    pack: PackFormat | None = None
    undo_pack_from_name: bool = False


class PurchaseNewItem(BaseModel):
    name: str = Field(min_length=1, max_length=ITEM_NAME_MAX_LENGTH)
    brand: str | None = Field(default=None, max_length=ITEM_BRAND_MAX_LENGTH)
    ean: str | None = None
    price: float | None = None
    price_per: Literal["KILOGRAM"] | None = None
    quantity: str | None = None
    article: ArticleCode | None = None
    reduced: bool = False
    price_before: float | None = None
    pack: PackFormat | None = None


class PurchaseCloseBody(BaseModel):
    purchase_id: str | None = None
    store: str = Field(min_length=1, max_length=STORE_NAME_MAX_LENGTH)
    total: float | None = None
    lines: list[PurchaseLine] = Field(min_length=1, max_length=200)
    new_items: list[PurchaseNewItem] = Field(default_factory=list, max_length=200)
    date: date_cls | None = None


class PurchaseManualBody(BaseModel):
    store: str | None = Field(default=None, max_length=STORE_NAME_MAX_LENGTH)
    date: date_cls
    total: float | None = None
    scan_id: str | None = None


class PurchasePatchBody(BaseModel):
    store: str | None = Field(default=None, max_length=STORE_NAME_MAX_LENGTH)
    date: date_cls | None = None
    total: float | None = None


class PurchaseRead(BaseModel):
    id: str
    list_id: str
    opened_at: datetime
    tears_off_at: datetime
    closed_at: datetime | None
    store: str | None
    total: float | None


class PurchaseReceipt(BaseModel):
    scan_id: str
    content_type: str | None
    pages: int | None


class PurchaseHeader(PurchaseRead):
    has_receipt: bool
    receipt: PurchaseReceipt | None = None


class PurchaseSummary(PurchaseHeader):
    line_count: int
    items_total: float | None = None
    items: list[ItemRead] | None = None


class PurchasePage(BaseModel):
    purchases: list[PurchaseSummary]
    total: int


class PurchaseSearchTrip(BaseModel):
    trip: PurchaseSummary
    lines: list[ItemRead]


class PurchaseSearchResults(BaseModel):
    results: list[PurchaseSearchTrip]
