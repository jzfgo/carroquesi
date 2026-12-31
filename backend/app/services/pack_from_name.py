import re

from pydantic import ValidationError
from sqlmodel import Session, case, col, select

from app.db.models import BarcodeCache, ListItem, pack_columns
from app.schemas.items import ContentUnit, PackFormat
from app.services.quantity import UNIT_TO_BASE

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

_CONTAINERS: dict[str, str] = {
    "brik": "brik",
    "briks": "brik",
    "brick": "brik",
    "bricks": "brik",
    "botella": "botella",
    "botellas": "botella",
    "botellin": "botellín",
    "botellín": "botellín",
    "botellines": "botellín",
    "lata": "lata",
    "latas": "lata",
    "bandeja": "bandeja",
    "bandejas": "bandeja",
    "malla": "malla",
    "mallas": "malla",
    "tarro": "tarro",
    "tarros": "tarro",
    "bote": "bote",
    "botes": "bote",
    "frasco": "frasco",
    "frascos": "frasco",
    "garrafa": "garrafa",
    "garrafas": "garrafa",
}
_PLURALS = "|".join(sorted((w for w in _CONTAINERS if w.endswith("s")), key=len, reverse=True))
_CONTAINER = re.compile(
    rf"{_START}(?:(\d+)\s*(?=(?:{_PLURALS})(?!\w))|(1)\s*)?"
    rf"({'|'.join(sorted(_CONTAINERS, key=len, reverse=True))})(?!\w)",
    re.IGNORECASE,
)

_EMPTY_BRACKETS = re.compile(r"\(\s*\)|\[\s*\]")
_INNER_SPACE = re.compile(r"(?<=[(\[])\s+|\s+(?=[)\]])")
_DANGLING_WORDS = ("de", "en", "x")
_DANGLING_MARKS = "-–·,:/"

_MAX_NAME = 200

_THOUSANDS = re.compile(r"^[1-9]\d{0,2}\.\d{3}$")


def _pack(
    count: int, content: str | None, unit: str | None, container: str | None = None
) -> dict | None:
    if content is not None and _THOUSANDS.match(content):
        return None
    try:
        pack = PackFormat(
            count=count,
            content=float(content.replace(",", ".")) if content else None,
            unit=_UNITS[unit.lower()] if unit else None,
            container=container,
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


def _containers(name: str, rest: str) -> list[re.Match[str]]:
    return [m for m in _CONTAINER.finditer(rest) if re.search(r"[^\W\d_]", name[: m.start()])]


def format_in_name(name: str) -> tuple[str, dict] | None:
    if len(name) > _MAX_NAME:
        return None
    name = re.sub(r"\s+", " ", name)
    rest = name
    both = _spans(_COUNT_AND_CONTENT, rest)
    for m in both:
        rest = _blank(rest, m)
    contents = _spans(_CONTENT, rest)
    for m in contents:
        rest = _blank(rest, m)
    counts = _spans(_COUNT, rest)
    for m in counts:
        rest = _blank(rest, m)
    containers = _containers(name, rest)
    container = None
    container_count = None
    if len(containers) == 1:
        rest = _blank(rest, containers[0])
        container = _CONTAINERS[containers[0][3].lower()]
        container_count = containers[0][1] or containers[0][2]

    if both:
        if len(both) > 1 or contents or counts or container_count:
            return None
        count, content, unit = int(both[0][1]), both[0][2], both[0][3]
    else:
        if len(contents) > 1 or len(counts) > 1 or (counts and container_count):
            return None
        if not (contents or counts or container):
            return None
        if counts:
            count = int(next(g for g in counts[0].groups() if g))
        else:
            count = int(container_count) if container_count else 1
        content, unit = (contents[0][1], contents[0][2]) if contents else (None, None)

    pack = _pack(count, content, unit, container)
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


def has_size(pack: dict | None) -> bool:
    return pack is not None and (pack["content"] is not None or pack["count"] > 1)


def base_size(count: int | None, content: float | None, unit: str | None) -> tuple | None:
    pack = {"count": count or 1, "content": content}
    if not has_size(pack):
        return None
    if content is not None and unit in UNIT_TO_BASE:
        factor, basis = UNIT_TO_BASE[unit]
        return count or 1, round(content * factor, 6), basis
    return count or 1, content, unit


_GUESSED = ("name", "receipt", "openfoodfacts", "copied")


def write_format(
    item: ListItem, pack: dict | None, source: str | None, container_source: str | None
) -> None:
    for column, value in pack_columns(pack).items():
        setattr(item, column, value)
    item.pack_source = source if item.pack is not None else None
    item.pack_container_source = container_source if item.pack_container else None


def container_alone(container: str) -> dict:
    return {"count": 1, "content": None, "unit": None, "container": container}


def fill_size(item: ListItem, pack: dict | None, source: str) -> None:
    current = item.pack
    if pack is None or has_size(current) or (current is not None and not has_size(pack)):
        return
    if item.pack_container:
        container, container_source = item.pack_container, item.pack_container_source
    else:
        container, container_source = pack.get("container"), source
    write_format(item, {**pack, "container": container}, source, container_source)


def fill_from_receipt(item: ListItem, pack: dict | None) -> None:
    fill_size(item, pack, "receipt")


def format_in_list(session: Session, list_id: str, ean: str) -> dict | None:
    source = session.exec(
        select(ListItem)
        .where(
            ListItem.list_id == list_id,
            ListItem.ean == ean,
            (col(ListItem.pack_content).is_not(None))
            | (col(ListItem.pack_count) > 1)
            | (col(ListItem.pack_container).is_not(None)),
        )
        .order_by(
            case(
                ((col(ListItem.pack_content).is_not(None)) | (col(ListItem.pack_count) > 1), 0),
                else_=1,
            ),
            col(ListItem.updated_at).desc(),
        )
    ).first()
    return source.pack if source is not None else None


def format_from_openfoodfacts(quantity: str | None) -> dict | None:
    return format_in_quantity((quantity or "").replace("℮", ""))


def fill_from_openfoodfacts(item: ListItem, quantity: str | None) -> None:
    fill_size(item, format_from_openfoodfacts(quantity), "openfoodfacts")


def _is_one_weight(pack: dict) -> bool:
    return pack["count"] == 1 and pack["unit"] in ("g", "kg")


def fill_from_name(item: ListItem) -> None:
    if item.pack_from_name_disabled:
        return
    if has_size(item.pack) and item.pack_source not in _GUESSED:
        return
    found = format_in_name(item.name)
    if found is None:
        return
    if item.price_per == "KILOGRAM" and item.quantity and _is_one_weight(found[1]):
        return
    typed = item.pack_container if item.pack_container_source == "manual" else None
    if typed and found[1]["container"] not in (None, typed):
        return
    item.name_as_entered = item.name
    item.name, pack = found
    if item.pack_container and (typed or not pack["container"]):
        container, container_source = item.pack_container, item.pack_container_source
    else:
        container, container_source = pack["container"], "name"
    write_format(item, {**pack, "container": container}, "name", container_source)


def can_undo_from_name(item: ListItem) -> bool:
    from_name = "name" in (item.pack_source, item.pack_container_source)
    return item.pack is not None and item.name_as_entered is not None and from_name


def undo_from_name(item: ListItem) -> bool:
    if not can_undo_from_name(item):
        return False
    pack, typed_name = item.pack, item.name_as_entered
    assert pack is not None and typed_name is not None
    size = has_size(pack) and item.pack_source != "name"
    container_source = item.pack_container_source if item.pack_container_source != "name" else None
    container = pack["container"] if container_source else None
    if size:
        write_format(item, {**pack, "container": None}, item.pack_source, None)
    elif container:
        write_format(item, container_alone(container), container_source, container_source)
    else:
        write_format(item, None, None, None)
    item.name = typed_name
    item.name_as_entered = None
    item.pack_from_name_disabled = True
    return True


def drop_format_when_weighed(item: ListItem) -> None:
    pack = item.pack
    if item.price_per != "KILOGRAM" or pack is None:
        return
    if has_size(pack) and item.pack_source not in _GUESSED:
        return
    item.name_as_entered = None
    typed = pack["container"] if item.pack_container_source == "manual" else None
    if typed is None and pack["container"] and item.pack_container_source == "name":
        item.name = f"{item.name} {pack['container']}"
    if item.pack_source == "name" and pack and pack["count"] == 1 and pack["unit"]:
        figure = f"{pack['content']:g}".replace(".", ",")
        size = f"{figure} {pack['unit']}"
        if not item.quantity:
            item.quantity = size
        elif _is_one_weight(pack):
            item.name = f"{item.name} {size}"
    if typed:
        write_format(item, container_alone(typed), "manual", "manual")
        return
    write_format(item, None, None, None)


_GUESSED_FROM_A_CODE = ("openfoodfacts", "copied")


def format_from_ean(session: Session, item: ListItem, ean: str) -> None:
    kept = None
    if item.pack_source in _GUESSED_FROM_A_CODE:
        kept = item.pack, item.pack_source, item.pack_container_source
        own = item.pack_container_source not in _GUESSED_FROM_A_CODE
        container = item.pack_container if own else None
        source = item.pack_container_source
        write_format(item, container_alone(container) if container else None, source, source)
    cleared = item.pack
    fill_size(item, format_in_list(session, item.list_id, ean), "copied")
    cached = session.exec(select(BarcodeCache).where(BarcodeCache.ean == ean)).first()
    fill_from_openfoodfacts(item, cached.quantity if cached else None)
    if kept is not None and item.pack == cleared:
        write_format(item, *kept)
