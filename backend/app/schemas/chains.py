from typing import Annotated

from pydantic import BaseModel, Field

ArticleCode = Annotated[str, Field(pattern=r"^\d{1,16}$")]


class ChainRead(BaseModel):
    name: str
    store_keys: list[str]
    own_brands: list[str]
    reads_label_weight: bool


class DecodedLabel(BaseModel):
    format: str
    article: str
    reduced: bool | None = None
    weight_g: int | None = None
    price_per_kg_cents: int | None = None
    total_cents: int


class LabelRead(DecodedLabel):
    chain: str
