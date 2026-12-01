from dataclasses import dataclass
from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, Field

from app.services.quantity import Basis


class _Record(BaseModel):
    list_id: str
    period: str


class _LineCoverage(BaseModel):
    lines_total: int
    lines_priced: int


class MonthPoint(BaseModel):
    month: str
    total: float
    approximate: bool


class Baseline(BaseModel):
    months: list[str]
    mean: float


class Totals(_Record):
    type: Literal["totals"] = "totals"
    total: float
    approximate: bool
    trips: int
    trips_confirmed: int
    vs_previous: float | None
    trips_previous: int | None
    baseline: Baseline | None
    vs_average: float | None
    vs_last_year: float | None
    series: list[MonthPoint]


class StoreSpend(BaseModel):
    store_key: str | None
    name: str
    amount: float
    trips: int


class ByStore(_Record):
    type: Literal["by_store"] = "by_store"
    stores: list[StoreSpend]


class ProductSpend(BaseModel):
    name: str
    brand: str | None
    amount: float
    average: float | None
    vs_average: float | None
    new: bool
    quantity: float | None
    measure: Literal["ud", "kg"]
    trips: int


class TopProducts(_Record, _LineCoverage):
    type: Literal["top_products"] = "top_products"
    products: list[ProductSpend]
    most_frequent: ProductSpend | None


class ProductMove(BaseModel):
    name: str
    brand: str | None
    amount: float
    average: float
    delta: float


class ProductMoves(_Record):
    type: Literal["product_moves"] = "product_moves"
    rises: list[ProductMove]
    falls: list[ProductMove]


class RequesterSpend(BaseModel):
    user_id: str
    name: str
    amount: float
    lines: int


class ByRequester(_Record, _LineCoverage):
    type: Literal["by_requester"] = "by_requester"
    requesters: list[RequesterSpend]


class Cadence(_Record):
    type: Literal["cadence"] = "cadence"
    trips: int
    mean_days_between: float | None


@dataclass(frozen=True)
class SavingsThresholds:
    min_saving_pct: float = 0.10
    min_monthly_eur: float = 1.0
    min_observations: int = 1
    window_days: int = 90
    max_spread_pct: float = 0.15
    max_suggestions: int = 5


DEFAULT_THRESHOLDS = SavingsThresholds()


class Suggestion(BaseModel):
    name: str
    brand: str | None
    basis: Basis
    paid_store_key: str
    paid_store: str
    paid_price: float
    cheaper_store_key: str
    cheaper_store: str
    cheaper_price: float
    cheaper_seen_at: date
    saving_pct: float
    monthly_eur: float


class CheaperElsewhere(_Record):
    type: Literal["cheaper_elsewhere"] = "cheaper_elsewhere"
    suggestions: list[Suggestion]
    thresholds: SavingsThresholds


class Markdowns(_Record):
    type: Literal["markdowns"] = "markdowns"
    lines: int
    paid: float
    before: float
    saved: float


Insight = Annotated[
    Totals
    | ByStore
    | TopProducts
    | ProductMoves
    | ByRequester
    | Cadence
    | CheaperElsewhere
    | Markdowns,
    Field(discriminator="type"),
]


class Coverage(_LineCoverage):
    trips: int
    trips_confirmed: int
    unattributed: float | None
    lines_over: float | None
    trips_lines_over: int
    tripless_lines: int


class SpendReport(BaseModel):
    list_id: str
    period: str
    tz: str
    insights: list[Insight]
    coverage: Coverage
