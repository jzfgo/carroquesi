from typing import Literal

from pydantic import BaseModel

CategorySource = Literal["typed", "openfoodfacts", "ai"]


class CategoryRead(BaseModel):
    id: str
    name: str
