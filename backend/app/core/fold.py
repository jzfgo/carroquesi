import re
import unicodedata
from functools import lru_cache


@lru_cache(maxsize=8192)
def fold_name(text: str) -> str:
    text = text.lower()
    text = "".join(c for c in unicodedata.normalize("NFD", text) if unicodedata.category(c) != "Mn")
    return re.sub(r"\s+", " ", text).strip()


def product_key(name: str, brand: str | None) -> tuple[str, str]:
    return fold_name(name), fold_name(brand or "")
