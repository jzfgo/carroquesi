from pydantic import BaseModel, Field

from app.schemas.items import PackFormat


class BarcodeRead(BaseModel):
    ean: str
    name: str | None = None
    brand: str | None = None
    stores: list[str] = Field(default_factory=list)
    pack: PackFormat | None = None
    list_pack: PackFormat | None = None
