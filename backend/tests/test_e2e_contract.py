import json
import re
from collections.abc import Iterator
from pathlib import Path
from typing import Any

from fastapi.routing import APIRoute
from pydantic import TypeAdapter

from app.db.models import _now
from app.main import app
from app.services.feature_flags import REGISTRY


def _api_routes(routes: list[Any]) -> Iterator[APIRoute]:
    for route in routes:
        if isinstance(route, APIRoute):
            yield route
        inner = getattr(route, "original_router", None)
        if inner is not None:
            yield from _api_routes(inner.routes)


ROUTES = {
    (method, route.path): route
    for route in _api_routes(app.routes)
    for method in route.methods or ()
}

assert len(ROUTES) > 20, "no routes found: the walk needs updating"


def response_model(method: str, path: str) -> Any:
    route = ROUTES.get((method, path))
    assert route is not None, f"{method} {path} is not a route"
    assert route.response_model is not None, f"{method} {path} declares no response_model"
    assert route.response_model_by_alias, f"{method} {path} serializes without aliases"
    for opt in ("exclude_none", "exclude_unset", "exclude_defaults"):
        assert not getattr(route, f"response_model_{opt}"), f"{method} {path} sets {opt}"
    return route.response_model


def assert_exact(model: Any, payload: Any):
    obj = TypeAdapter(model).validate_python(payload)
    expected = TypeAdapter(model).dump_python(obj, mode="json", by_alias=True)
    assert payload == expected, f"{model} mismatch.\nPayload: {payload}\nExpected: {expected}"


def test_e2e_fixtures_match_backend_schemas():
    fixtures_path = Path(__file__).parent.parent.parent / "frontend" / "tests" / "fixtures.json"
    assert fixtures_path.exists(), f"Fixtures file not found at {fixtures_path}"

    with open(fixtures_path) as f:
        content = f.read()
        data = json.loads(content)

    assert _now().utcoffset() is not None, "timestamps are naive: the fixtures must drop the 'Z'"
    for dt in re.findall(r'"\d{4}-\d{2}-\d{2}T[\d:.]+[^"]*"', content):
        assert re.fullmatch(r"\d{4}-\d{2}-\d{2}T[\d:.]+Z", dt.strip('"')), (
            f"UTC with 'Z' only: {dt}"
        )

    assert_exact(response_model("GET", "/users/me"), data["ALICE"])

    default_on_features = {name for name, f in REGISTRY.items() if f.default}
    alice_features = set(data["ALICE"]["features"])
    assert default_on_features.issubset(alice_features), (
        f"ALICE features ({alice_features}) must include all default-on features ({default_on_features}) "
        "to ensure E2E tests and visual baselines reflect what production renders."
    )
    assert alice_features <= set(REGISTRY.keys()), (
        f"ALICE features ({alice_features}) contains unknown flags not in REGISTRY"
    )

    assert_exact(response_model("GET", "/lists"), data["SEED_LISTS"])

    items_model = response_model("GET", "/lists/{list_id}/items")
    for items in data["SEED_ITEMS"].values():
        assert_exact(items_model, items)

    members_model = response_model("GET", "/lists/{list_id}/members")
    for members in data["SEED_MEMBERS"].values():
        assert_exact(members_model, members)

    assert_exact(response_model("POST", "/lists/{list_id}/receipt"), data["SEED_RECEIPT_RESULT"])

    stores_model = response_model("GET", "/lists/{list_id}/stores")
    for stores in data["SEED_STORES"].values():
        assert_exact(stores_model, stores)

    assert_exact(response_model("POST", "/auth/sync"), data["ALICE"])
    assert_exact(response_model("POST", "/lists"), data["SEED_CREATED_LIST"])
    item_model = response_model("POST", "/lists/{list_id}/items")
    assert_exact(item_model, data["SEED_CREATED_ITEM"])
    assert_exact(item_model, data["SEED_IMPULSE_ITEM"])
    prices_path = "/lists/{list_id}/items/{item_id}/prices"
    assert_exact(response_model("POST", prices_path), data["SEED_PRICE_ENTRY"])
    assert_exact(response_model("PATCH", prices_path), data["SEED_PRICE_ENTRY"])
    assert_exact(response_model("GET", prices_path), data["SEED_PRICE_HISTORY"])
    assert_exact(
        response_model("POST", "/lists/{list_id}/receipt-prices"),
        data["SEED_RECEIPT_APPLY_RESULT"],
    )
    assert_exact(
        response_model("GET", "/lists/{list_id}/updated-at"),
        data["SEED_UPDATED_AT"],
    )

    assert_exact(response_model("GET", "/lists/{list_id}/purchases"), data["SEED_TRIPS"])
    assert_exact(
        response_model("GET", "/lists/{list_id}/purchases/{purchase_id}/receipt-scans"),
        data["SEED_RECEIPT_SCANS"],
    )
    assert_exact(
        response_model("GET", "/lists/{list_id}/receipts/{scan_id}/file-url"),
        data["SEED_FILE_URL_RESULT"],
    )
    assert_exact(
        response_model("POST", "/lists/{list_id}/receipts/{scan_id}/upload-url"),
        data["SEED_UPLOAD_URL_RESULT"],
    )
