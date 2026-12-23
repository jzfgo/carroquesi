import re
import unicodedata

from rapidfuzz import fuzz

from app.db.models import ListItem
from app.schemas.items import PackFormat
from app.schemas.receipt import MatchedLine, ParsedLine, UnmatchedLine
from app.services.pack_from_name import format_in_name, name_without_format

MATCH_THRESHOLD = 70
SUGGEST_THRESHOLD = 55


def normalise(text: str) -> str:
    text = text.lower()
    text = "".join(c for c in unicodedata.normalize("NFD", text) if unicodedata.category(c) != "Mn")
    text = re.sub(r"^\d+\s+", "", text)
    return re.sub(r"\s+", " ", text).strip()


def match_lines(
    lines: list[ParsedLine],
    purchased_items: list[ListItem],
    learned: dict[str, list[str]],
) -> tuple[list[MatchedLine], list[UnmatchedLine]]:
    matched: list[MatchedLine] = []
    unmatched: list[UnmatchedLine] = []

    assigned: set[str] = set()

    def free(item: ListItem) -> bool:
        return item.id not in assigned

    for line in lines:
        if line.line_total < 0 or line.unit_price < 0:
            unmatched.append(
                UnmatchedLine(
                    receipt_name=line.name,
                    price_type=line.price_type,
                    unit_price=line.unit_price,
                    quantity=line.quantity,
                    line_total=line.line_total,
                )
            )
            continue

        norm = normalise(line.name)
        found = format_in_name(line.name)
        pack = PackFormat(**found[1]) if found else None

        item = next(
            (
                i
                for learned_name in learned.get(norm, [])
                for i in purchased_items
                if free(i) and normalise(name_without_format(i.name)) == learned_name
            ),
            None,
        )
        if item:
            assigned.add(item.id)
            matched.append(
                MatchedLine(
                    receipt_name=line.name,
                    item_id=item.id,
                    item_name=item.name,
                    price_type=line.price_type,
                    unit_price=line.unit_price,
                    quantity=line.quantity,
                    line_total=line.line_total,
                    pack=pack,
                )
            )
            continue

        best_score = 0
        best_item: ListItem | None = None
        for item in filter(free, purchased_items):
            score = fuzz.token_sort_ratio(norm, normalise(item.name))
            if score > best_score:
                best_score = score
                best_item = item

        if best_score >= MATCH_THRESHOLD and best_item:
            assigned.add(best_item.id)
            matched.append(
                MatchedLine(
                    receipt_name=line.name,
                    item_id=best_item.id,
                    item_name=best_item.name,
                    price_type=line.price_type,
                    unit_price=line.unit_price,
                    quantity=line.quantity,
                    line_total=line.line_total,
                    pack=pack,
                )
            )
        else:
            unmatched.append(
                UnmatchedLine(
                    receipt_name=line.name,
                    price_type=line.price_type,
                    unit_price=line.unit_price,
                    quantity=line.quantity,
                    line_total=line.line_total,
                    pack=pack,
                    suggested_item_id=(
                        best_item.id if best_item and best_score >= SUGGEST_THRESHOLD else None
                    ),
                )
            )

    return matched, unmatched
