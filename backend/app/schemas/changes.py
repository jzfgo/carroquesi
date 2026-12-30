from pydantic import BaseModel, Field

from app.schemas.items import ItemRead
from app.schemas.members import MemberRead
from app.schemas.purchases import PurchaseHeader
from app.schemas.stores import StoreRead


class ListHeader(BaseModel):
    id: str
    name: str
    emoji: str | None
    owner_id: str


class ListDeletions(BaseModel):
    items: list[str] = Field(default_factory=list, description="Item ids.")
    purchases: list[str] = Field(default_factory=list, description="Purchase ids.")
    members: list[str] = Field(default_factory=list, description="User ids.")


class ListChangesRead(BaseModel):
    cursor: str | None = Field(
        description="Send it back as `since` on the next call. null: send no `since`."
    )
    full: bool = Field(
        description=(
            "true: this is the whole list, so replace the local copy. "
            "false: apply these rows and deletions to it."
        )
    )
    header: ListHeader | None = Field(description="null when it did not change.")
    items: list[ItemRead]
    purchases: list[PurchaseHeader]
    stores: list[StoreRead]
    members: list[MemberRead]
    deleted: ListDeletions
