from dataclasses import dataclass

import httpx

from app.core.http import HEADERS

FOUND_STATUSES = ("success", 1)

ANSWER_STATUSES = (200, 404)

SISTER_SITES = [
    "https://es.openfoodfacts.org/api/v2/product/{ean}.json",
    "https://es.openbeautyfacts.org/api/v2/product/{ean}.json",
    "https://es.openproductsfacts.org/api/v2/product/{ean}.json",
    "https://es.openpetfoodfacts.org/api/v2/product/{ean}.json",
]

FIELDS = ",".join(
    (
        "product_name_es",
        "product_name",
        "generic_name_es",
        "generic_name",
        "brands",
        "stores",
        "quantity",
        "categories_tags",
        "compared_to_category",
    )
)


class OpenFoodFactsUnavailable(Exception):
    pass


@dataclass(frozen=True)
class OpenFoodFactsProduct:
    name: str
    brand: str | None
    stores: str | None
    quantity: str | None
    categories_tags: list[str]
    category: str | None


def _read(product: dict) -> OpenFoodFactsProduct | None:
    name = (
        product.get("product_name_es")
        or product.get("product_name")
        or product.get("generic_name_es")
        or product.get("generic_name")
        or ""
    )
    if not name:
        return None
    brand = (product.get("brands") or "").split(",")[0].strip() or None
    return OpenFoodFactsProduct(
        name=name,
        brand=brand,
        stores=product.get("stores") or None,
        quantity=product.get("quantity") or None,
        categories_tags=list(product.get("categories_tags") or []),
        category=product.get("compared_to_category") or None,
    )


def fetch_product(ean: str) -> OpenFoodFactsProduct | None:
    unanswered = False
    for url_template in SISTER_SITES:
        try:
            resp = httpx.get(
                url_template.format(ean=ean),
                params={"fields": FIELDS},
                headers=HEADERS,
                timeout=5.0,
            )
        except httpx.HTTPError:
            unanswered = True
            continue
        if resp.status_code == 429:
            raise OpenFoodFactsUnavailable
        if resp.status_code not in ANSWER_STATUSES:
            unanswered = True
            continue
        try:
            data = resp.json()
        except ValueError:
            unanswered = True
            continue
        if not isinstance(data, dict):
            unanswered = True
            continue

        if data.get("status") not in FOUND_STATUSES or not isinstance(data.get("product"), dict):
            continue
        found = _read(data["product"])
        if found is not None:
            return found

    if unanswered:
        raise OpenFoodFactsUnavailable
    return None
