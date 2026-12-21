from typing import Literal

from pydantic import BaseModel


class UserRead(BaseModel):
    id: str
    email: str
    display_name: str | None
    photo_url: str | None
    features: list[str] = []
    receipt_consent: Literal["granted", "declined"] | None = None
    classify_consent: Literal["granted", "declined"] | None = None


class ReceiptConsentUpdate(BaseModel):
    consent: Literal["granted", "declined"]


class ClassifyConsentUpdate(BaseModel):
    consent: Literal["granted", "declined"]
