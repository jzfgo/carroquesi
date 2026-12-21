from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.chains import ArticleCode
from app.schemas.items import ITEM_NAME_MAX_LENGTH, PackFormat


class ParsedLine(BaseModel):
    name: str
    price_type: Literal["UNIT", "KILOGRAM", "MULTI"]
    unit_price: float
    quantity: float | None = None
    line_total: float


class ReceiptScanRequest(BaseModel):
    store: str | None = None
    receipt_date: str | None = None
    receipt_total: float | None = None
    inference_source: str | None = None
    lines: list[ParsedLine]
    purchase_id: str | None = None


class MatchedLine(BaseModel):
    receipt_name: str
    item_id: str
    item_name: str
    price_type: Literal["UNIT", "KILOGRAM", "MULTI"]
    unit_price: float
    quantity: float | None = None
    line_total: float
    pack: PackFormat | None = None


class UnmatchedLine(BaseModel):
    receipt_name: str
    price_type: Literal["UNIT", "KILOGRAM", "MULTI"]
    unit_price: float
    quantity: float | None = None
    line_total: float
    pack: PackFormat | None = None
    suggested_item_id: str | None = Field(
        default=None,
        description=(
            "Closest free item scoring under the match threshold. Advisory: it reserves"
            " nothing, and a later line may match the same item."
        ),
    )


class ReceiptScanTargetPurchase(BaseModel):
    id: str
    store: str | None = None
    opened_at: datetime
    total: float | None = None


class ReceiptScanResult(BaseModel):
    scan_id: str
    store: str | None = None
    receipt_date: str | None = None
    receipt_total: float | None = None
    matched: list[MatchedLine]
    unmatched: list[UnmatchedLine]
    target_purchase: ReceiptScanTargetPurchase | None = None


class PricePatch(BaseModel):
    item_id: str
    price: float
    price_per: Literal["KILOGRAM"] | None = None
    store: str | None = None
    quantity: str | None = None
    article: ArticleCode | None = None
    reduced: bool | None = None
    price_before: float | None = None
    pack: PackFormat | None = None
    read_pack: PackFormat | None = None


class NameMappingCreate(BaseModel):
    store: str
    receipt_name: str
    item_name: str
    item_brand: str | None = None


class NewPurchasedItem(BaseModel):
    name: str = Field(min_length=1, max_length=ITEM_NAME_MAX_LENGTH)
    brand: str | None = None
    ean: str | None = None
    price: float
    price_per: Literal["KILOGRAM"] | None = None
    store: str | None = None
    quantity: str | None = None
    article: ArticleCode | None = None
    reduced: bool = False
    price_before: float | None = None
    pack: PackFormat | None = None
    read_pack: PackFormat | None = None


class ReceiptPriceBatch(BaseModel):
    scan_id: str | None = None
    receipt_date: str | None = None
    store: str | None = None
    receipt_total: float | None = None
    patches: list[PricePatch] = []
    new_items: list[NewPurchasedItem] = []
    mappings: list[NameMappingCreate] = []
    purchase_id: str | None = None


class ReceiptPriceApplyResult(BaseModel):
    items_updated: int
    items_created: int
    items_skipped: int = 0


class ReceiptUploadUrlRequest(BaseModel):
    content_type: str
    pages: int | None = Field(default=None, ge=1)


class ReceiptUploadUrlResult(BaseModel):
    upload_url: str
    expires_in: int


class ReceiptFileUrlResult(BaseModel):
    url: str
    content_type: str
    pages: int | None


class ReceiptThumbUrlResult(BaseModel):
    url: str


class ReceiptScanSummary(BaseModel):
    id: str
    store: str | None
    receipt_at: datetime | None
    receipt_total: float | None
    has_file: bool
    file_content_type: str | None
    file_pages: int | None
    created_at: datetime
