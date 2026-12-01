from pydantic import BaseModel

from app.schemas.items import PackFormat


class BarcodeRead(BaseModel):
    ean: str
    name: str
    brand: str | None
    stores: list[str]
    pack: PackFormat | None = None
