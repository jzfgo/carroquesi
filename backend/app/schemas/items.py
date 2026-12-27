from datetime import datetime
from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    BeforeValidator,
    Field,
    computed_field,
    field_validator,
    model_validator,
)

from app.schemas.categories import CategoryRead, CategorySource, openfoodfacts_from_legacy_off

ContentUnit = Literal["g", "kg", "ml", "cl", "dl", "l"]

ITEM_NAME_MAX_LENGTH = 200
ITEM_BRAND_MAX_LENGTH = 200
CONTAINER_MAX_LENGTH = 40

PackSource = Annotated[
    Literal["manual", "name", "receipt", "openfoodfacts", "copied"],
    BeforeValidator(openfoodfacts_from_legacy_off),
]


class PackFormat(BaseModel):
    count: int = Field(default=1, ge=1, le=1000)
    content: float | None = Field(default=None, ge=0.001, le=100_000, allow_inf_nan=False)
    unit: ContentUnit | None = None
    container: str | None = Field(default=None, max_length=CONTAINER_MAX_LENGTH)

    @field_validator("container")
    @classmethod
    def container_trimmed_lowercase(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return " ".join(value.split()).lower() or None

    @model_validator(mode="after")
    def content_and_unit_together(self) -> PackFormat:
        if (self.content is None) != (self.unit is None):
            raise ValueError("content and unit go together")
        if self.content is None and self.count == 1 and self.container is None:
            raise ValueError("an empty format is null, not count 1")
        return self


class ItemCreate(BaseModel):
    name: str = Field(min_length=1, max_length=ITEM_NAME_MAX_LENGTH)
    quantity: str | None = None
    brand: str | None = Field(default=None, max_length=ITEM_BRAND_MAX_LENGTH)
    stores: list[str] = Field(default_factory=list)
    ean: str | None = None
    price: float | None = Field(default=None, description="0 or more.")
    price_per: Literal["KILOGRAM"] | None = None
    price_store: str | None = None
    pack: PackFormat | None = None

    @model_validator(mode="after")
    def price_per_requires_price(self) -> ItemCreate:
        if self.price_per is not None and self.price is None:
            raise ValueError("price_per requires price to be set")
        return self


class ItemUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=ITEM_NAME_MAX_LENGTH)
    quantity: str | None = None
    brand: str | None = Field(default=None, max_length=ITEM_BRAND_MAX_LENGTH)
    stores: list[str] | None = None
    purchased: bool | None = None
    price: float | None = Field(
        default=None,
        description=(
            "Above 0. null clears the price; refused (422) once the line's purchase is closed."
        ),
    )
    price_per: Literal["KILOGRAM"] | None = Field(
        default=None, description="Travels with price: refused on its own."
    )
    pack: PackFormat | None = None
    pack_source: PackSource | None = None
    undo_pack_from_name: bool = False
    ean: str | None = Field(default=None, pattern=r"^[0-9]{8}$|^[0-9]{13}$")
    category: str | None = Field(
        default=None,
        description=(
            "A category id from GET /categories, stored as typed for the line's product. "
            "null is refused (422 unknown_category): a category cannot be cleared."
        ),
    )

    @model_validator(mode="after")
    def price_per_travels_with_price(self) -> ItemUpdate:
        if "price_per" in self.model_fields_set and "price" not in self.model_fields_set:
            raise ValueError("price_per requires price to be sent")
        if self.price_per is not None and self.price is None:
            raise ValueError("price_per requires price to be set")
        return self


class ItemRead(BaseModel):
    id: str
    list_id: str
    name: str
    quantity: str | None
    purchased_quantity: str | None
    brand: str | None
    stores: list[str]
    ean: str | None
    price: float | None
    price_per: Literal["KILOGRAM"] | None
    price_store: str | None
    price_before: float | None = None
    pack: PackFormat | None = None
    pack_source: PackSource | None = None
    pack_container_source: PackSource | None = None
    name_as_entered: str | None = Field(
        default=None,
        description="The name as typed, before the format was taken out of it; null once renamed.",
    )
    purchased_at: datetime | None
    purchase_id: str | None = None
    purchase_ends_at: datetime | None = Field(
        default=None,
        description=(
            "When the item's trip stops taking changes; null while pending; "
            "the Unix epoch (1970-01-01T00:00:00Z) for a purchased item with no live trip."
        ),
    )
    purchase_has_receipt: bool = False
    purchase_store: str | None = None
    bought_by_weight: bool = False
    category: CategoryRead | None = None
    category_source: CategorySource | None = None
    added_by: str
    created_at: datetime
    updated_at: datetime

    @computed_field
    @property
    def purchased(self) -> bool:
        return self.purchased_at is not None
