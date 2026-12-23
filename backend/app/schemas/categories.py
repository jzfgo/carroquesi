from typing import Annotated, Literal

from pydantic import BaseModel, BeforeValidator


def openfoodfacts_from_legacy_off(value: object) -> object:
    return "openfoodfacts" if value == "off" else value


CategorySource = Annotated[
    Literal["typed", "openfoodfacts", "ai"], BeforeValidator(openfoodfacts_from_legacy_off)
]


class CategoryRead(BaseModel):
    id: str
    name: str
