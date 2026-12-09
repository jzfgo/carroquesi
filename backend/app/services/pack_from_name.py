import re

from pydantic import ValidationError
from sqlmodel import Session, col, select

from app.db.models import ListItem, pack_columns
from app.schemas.items import ContentUnit, PackFormat

_NUM = r"\d+(?:[.,]\d+)?"
_UNIT = r"kgs?|kilos?|grs?|gramos?|g|ml|cl|dl|lts?|litros?|l"
_START = r"(?<![\w.,])"

_UNITS: dict[str, ContentUnit] = {
    "kg": "kg",
    "kgs": "kg",
    "kilo": "kg",
    "kilos": "kg",
    "g": "g",
    "gr": "g",
    "grs": "g",
    "gramo": "g",
    "gramos": "g",
    "ml": "ml",
    "cl": "cl",
    "dl": "dl",
    "l": "l",
    "lt": "l",
    "lts": "l",
    "litro": "l",
    "litros": "l",
}

_COUNT_AND_CONTENT = re.compile(
    rf"{_START}(?:pack\s*(?:de\s*)?)?(\d+)\s*[x×]\s*({_NUM})\s*({_UNIT})\.?(?!\w)",
    re.IGNORECASE,
)
_CONTENT = re.compile(rf"{_START}({_NUM})\s*({_UNIT})\.?(?!\w)", re.IGNORECASE)
_COUNT = re.compile(
    rf"(?:\bpack\s*(?:de\s*)?(\d+)|{_START}(\d+)\s*(?:uds?|unidades)\.?|(?<!\w)(?<!\d\s)x\s*(\d+))(?!\w)",
    re.IGNORECASE,
)

_EMPTY_BRACKETS = re.compile(r"\(\s*\)|\[\s*\]")
_INNER_SPACE = re.compile(r"(?<=[(\[])\s+|\s+(?=[)\]])")
_DANGLING_WORDS = ("de", "en", "x")
_DANGLING_MARKS = "-–·,:/"

_MAX_NAME = 200

_THOUSANDS = re.compile(r"^[1-9]\d{0,2}\.\d{3}$")


def _pack(count: int, content: str | None, unit: str | None) -> dict | None:
    if content is not None and _THOUSANDS.match(content):
        return None
    try:
        pack = PackFormat(
            count=count,
            content=float(content.replace(",", ".")) if content else None,
            unit=_UNITS[unit.lower()] if unit else None,
        )
    except ValidationError:
        return None
    return pack.model_dump()


def _clean(name: str) -> str:
    name = _EMPTY_BRACKETS.sub(" ", name)
    name = _INNER_SPACE.sub("", name)
    name = re.sub(r"\s+", " ", name).strip()
    while name:
        if name[-1] in _DANGLING_MARKS:
            name = name[:-1].rstrip()
            continue
        head, _, last = name.rpartition(" ")
        if head and last.lower() in _DANGLING_WORDS:
            name = head.rstrip()
            continue
        break
    return name


def _spans(pattern: re.Pattern[str], text: str) -> list[re.Match[str]]:
    return list(pattern.finditer(text))


def _blank(text: str, match: re.Match[str]) -> str:
    return text[: match.start()] + " " * (match.end() - match.start()) + text[match.end() :]


def format_in_name(name: str) -> tuple[str, dict] | None:
    if len(name) > _MAX_NAME:
        return None
    rest = re.sub(r"\s+", " ", name)
    both = _spans(_COUNT_AND_CONTENT, rest)
    for m in both:
        rest = _blank(rest, m)
    contents = _spans(_CONTENT, rest)
    for m in contents:
        rest = _blank(rest, m)
    counts = _spans(_COUNT, rest)
    for m in counts:
        rest = _blank(rest, m)

    if both:
        if len(both) > 1 or contents or counts:
            return None
        count, content, unit = int(both[0][1]), both[0][2], both[0][3]
    else:
        if len(contents) > 1 or len(counts) > 1 or not (contents or counts):
            return None
        count = int(next(g for g in counts[0].groups() if g)) if counts else 1
        content, unit = (contents[0][1], contents[0][2]) if contents else (None, None)

    pack = _pack(count, content, unit)
    stripped = _clean(rest)
    if pack is None or not re.search(r"[^\W\d_]", stripped):
        return None
    return stripped, pack


def name_without_format(name: str) -> str:
    found = format_in_name(name)
    return found[0] if found else name


def format_in_quantity(quantity: str | None) -> dict | None:
    if not quantity:
        return None
    text = quantity.strip()
    m = _COUNT_AND_CONTENT.fullmatch(text)
    if m:
        return _pack(int(m[1]), m[2], m[3])
    m = _CONTENT.fullmatch(text)
    if m:
        return _pack(1, m[1], m[2])
    return None


def fill_from_receipt(item: ListItem, pack: dict | None) -> None:
    if pack is None or item.pack is not None:
        return
    for column, value in pack_columns(pack).items():
        setattr(item, column, value)
    item.pack_source = "receipt"


def format_in_list(session: Session, list_id: str, ean: str) -> dict | None:
    source = session.exec(
        select(ListItem)
        .where(
            ListItem.list_id == list_id,
            ListItem.ean == ean,
            (col(ListItem.pack_content).is_not(None)) | (col(ListItem.pack_count) > 1),
        )
        .order_by(col(ListItem.updated_at).desc())
    ).first()
    return source.pack if source is not None else None


def format_from_off(quantity: str | None) -> dict | None:
    return format_in_quantity((quantity or "").replace("℮", ""))


def fill_from_off(item: ListItem, quantity: str | None) -> None:
    if item.pack is not None:
        return
    pack = format_from_off(quantity)
    if pack is None:
        return
    for column, value in pack_columns(pack).items():
        setattr(item, column, value)
    item.pack_source = "off"


def _is_one_weight(pack: dict) -> bool:
    return pack["count"] == 1 and pack["unit"] in ("g", "kg")


def fill_from_name(item: ListItem) -> None:
    if item.pack is not None and item.pack_source not in ("name", "receipt", "off", "copied"):
        return
    found = format_in_name(item.name)
    if found is None:
        return
    if item.price_per == "KILOGRAM" and item.quantity and _is_one_weight(found[1]):
        return
    item.name, pack = found
    for column, value in pack_columns(pack).items():
        setattr(item, column, value)
    item.pack_source = "name"


_GUESSED = ("name", "receipt", "off", "copied")


def drop_format_when_weighed(item: ListItem) -> None:
    if item.price_per != "KILOGRAM" or item.pack_source not in _GUESSED:
        return
    pack = item.pack
    if item.pack_source == "name" and pack and pack["count"] == 1 and pack["unit"]:
        figure = f"{pack['content']:g}".replace(".", ",")
        size = f"{figure} {pack['unit']}"
        if not item.quantity:
            item.quantity = size
        elif _is_one_weight(pack):
            item.name = f"{item.name} {size}"
    for column, value in pack_columns(None).items():
        setattr(item, column, value)
