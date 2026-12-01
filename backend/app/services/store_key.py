import re
import unicodedata

from sqlmodel import Session, select

from app.db.models import ReceiptNameMapping


def store_key(text: str) -> str:
    folded = text.lower()
    folded = "".join(
        c for c in unicodedata.normalize("NFD", folded) if unicodedata.category(c) != "Mn"
    )
    folded = re.sub(r"\s+", " ", folded).strip()
    key = "".join(c for c in folded if unicodedata.category(c)[0] in ("L", "N"))
    return key or folded


def merge_receipt_name_mapping_keys(session: Session) -> None:
    from app.services.receipt_matcher import normalise

    rows = session.exec(select(ReceiptNameMapping)).all()
    groups: dict[tuple[str, str], list[ReceiptNameMapping]] = {}
    for row in rows:
        groups.setdefault((store_key(row.store), normalise(row.receipt_name)), []).append(row)

    for (kstore, kname), group in groups.items():
        survivor = max(group, key=lambda r: (r.use_count, r.updated_at))
        for loser in group:
            if loser is not survivor:
                session.delete(loser)
        session.flush()
        survivor.use_count = sum(r.use_count for r in group)
        survivor.store = kstore
        survivor.receipt_name = kname
        session.add(survivor)
