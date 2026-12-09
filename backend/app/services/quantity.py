import re
from typing import Literal

UNIT_ALIASES: dict[str, str] = {
    "g": "g",
    "gr": "g",
    "gramo": "g",
    "gramos": "g",
    "kg": "kg",
    "kilo": "kg",
    "kilos": "kg",
    "ml": "ml",
    "cl": "cl",
    "dl": "dl",
    "l": "l",
    "litro": "l",
    "litros": "l",
}

Basis = Literal["kg", "l", "ud", "unit"]

UNIT_TO_BASE: dict[str, tuple[float, Literal["kg", "l"]]] = {
    "g": (0.001, "kg"),
    "kg": (1.0, "kg"),
    "ml": (0.001, "l"),
    "cl": (0.01, "l"),
    "dl": (0.1, "l"),
    "l": (1.0, "l"),
}

_QTY_RE = re.compile(r"^(\d+(?:[.,]\d+)?)\s*([a-zA-Z]+\.?)?", re.IGNORECASE)


def parse_quantity_factor(quantity: str | None, price_per: str | None) -> float | None:
    is_per_kg = price_per == "KILOGRAM"

    if not quantity:
        return None if is_per_kg else 1.0

    m = _QTY_RE.match(quantity.strip())
    if not m:
        return None if is_per_kg else 1.0

    value = float(m.group(1).replace(",", "."))
    unit = _unit(m.group(2))
    kg_factor = UNIT_TO_BASE[unit][0] if unit is not None else None

    if is_per_kg:
        return value * kg_factor if kg_factor is not None else None

    return 1.0 if kg_factor is not None else value


def _unit(raw: str | None) -> str | None:
    if raw is None:
        return None
    return UNIT_ALIASES.get(re.sub(r"\.$", "", raw).lower())


def _measure(quantity: str | None) -> tuple[float, Literal["kg", "l"]] | None:
    if not quantity:
        return None
    m = _QTY_RE.match(quantity.strip())
    if not m:
        return None
    unit = _unit(m.group(2))
    if unit is None:
        return None
    factor, basis = UNIT_TO_BASE[unit]
    return float(m.group(1).replace(",", ".")) * factor, basis


def effective_quantity(quantity: str | None, purchased_quantity: str | None) -> str | None:
    return purchased_quantity if purchased_quantity is not None else quantity


def line_amount(
    price: float | None,
    quantity: str | None,
    purchased_quantity: str | None,
    price_per: str | None,
) -> float | None:
    if price is None:
        return None
    factor = parse_quantity_factor(effective_quantity(quantity, purchased_quantity), price_per)
    return None if factor is None else price * factor


def unit_price(
    price: float,
    quantity: str | None,
    price_per: str | None,
    pack_count: int | None = None,
    pack_content: float | None = None,
    pack_content_unit: str | None = None,
) -> tuple[float, Basis]:
    if price_per == "KILOGRAM":
        return price, "kg"
    count = pack_count or 1
    if pack_content and pack_content_unit in UNIT_TO_BASE:
        factor, basis = UNIT_TO_BASE[pack_content_unit]
        return price / (count * pack_content * factor), basis
    if count > 1:
        return price / count, "ud"
    measure = _measure(quantity)
    if measure and measure[0]:
        return price / measure[0], measure[1]
    return price, "unit"
