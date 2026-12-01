from datetime import datetime
from typing import Literal

from pydantic import BaseModel

Board = Literal["kraft", "lino", "salvia", "niebla", "barro", "pizarra"]


class BoardPrefUpdate(BaseModel):
    board: Board


class ReportPref(BaseModel):
    enabled: bool


class ListCreate(BaseModel):
    name: str
    emoji: str | None = None


class ListUpdate(BaseModel):
    name: str | None = None
    emoji: str | None = None


class ListUpdatedAtRead(BaseModel):
    updated_at: datetime


class ListMemberBrief(BaseModel):
    user_id: str
    display_name: str


class ListRead(BaseModel):
    id: str
    name: str
    emoji: str | None
    owner_id: str
    created_at: datetime
    updated_at: datetime
    item_count: int = 0
    purchased_count: int = 0
    cart_count: int = 0
    members: list[ListMemberBrief] = []
    is_default: bool = False
    board: str | None = None
