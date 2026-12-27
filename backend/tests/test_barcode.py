from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient
from pytest_httpx import HTTPXMock
from sqlmodel import Session, select

from app.db.models import BarcodeCache, ListItem, User
from app.services.openfoodfacts_product import FIELDS

OFF_MAHOU = {
    "status": "success",
    "product": {
        "product_name_es": "Cerveza especial",
        "product_name": "Mahou 5 Estrellas",
        "brands": "Mahou",
        "stores": "Mercadona,Alcampo",
        "quantity": "6 x 33 cl",
        "categories_tags": ["en:beverages", "en:beers", "de:Other"],
        "compared_to_category": "en:beers",
    },
}

OFF_NO_ES_NAME = {
    "status": "success",
    "product": {
        "product_name_es": "",
        "product_name": "Generic Beer",
        "brands": "NoBrand,OtherBrand",
        "stores": None,
    },
}

OFF_NOT_FOUND = {"status": "failure"}

_EAN13 = "8411327122016"
_EAN8 = "12345678"


def _url(site: str, ean: str) -> str:
    return f"https://es.{site}.org/api/v2/product/{ean}.json?fields={FIELDS}"


_OFF_URL_EAN13 = _url("openfoodfacts", _EAN13)
_OFF_URL_EAN8 = _url("openfoodfacts", _EAN8)
_OBF_URL_EAN13 = _url("openbeautyfacts", _EAN13)
_OPF_URL_EAN13 = _url("openproductsfacts", _EAN13)
_OPFF_URL_EAN13 = _url("openpetfoodfacts", _EAN13)


def test_invalid_ean_returns_422(client: TestClient, httpx_mock: HTTPXMock):
    assert client.get("/barcode/123").status_code == 422
    assert client.get("/barcode/ABCDEFGHIJKLM").status_code == 422
    assert client.get("/barcode/123456789012345").status_code == 422


def test_valid_ean8_accepted(client: TestClient, httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=_OFF_URL_EAN8, json=OFF_MAHOU)
    assert client.get("/barcode/12345678").status_code == 200


def test_returns_product_from_openfoodfacts(client: TestClient, httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=_OFF_URL_EAN13, json=OFF_MAHOU)
    data = client.get("/barcode/8411327122016").json()
    assert data["name"] == "Cerveza especial"
    assert data["brand"] == "Mahou"
    assert data["stores"] == ["Mercadona", "Alcampo"]


@pytest.mark.parametrize("brand,served", [("a" * 200, "a" * 200), ("a" * 201, None)])
def test_a_brand_too_long_for_a_line_is_left_out(
    client: TestClient, httpx_mock: HTTPXMock, brand: str, served: str | None
):
    product = {"product_name_es": "Cerveza especial", "brands": brand}
    httpx_mock.add_response(url=_OFF_URL_EAN13, json={"status": "success", "product": product})

    fetched = client.get(f"/barcode/{_EAN13}").json()
    cached = client.get(f"/barcode/{_EAN13}").json()

    assert fetched["name"] == cached["name"] == "Cerveza especial"
    assert (fetched["brand"], cached["brand"]) == (served, served)


@pytest.mark.parametrize("name,served", [("a" * 200, "a" * 200), ("a" * 201, None)])
def test_a_name_too_long_for_a_line_is_left_out(
    client: TestClient, httpx_mock: HTTPXMock, name: str, served: str | None
):
    product = {"product_name_es": name, "brands": "Mahou"}
    httpx_mock.add_response(url=_OFF_URL_EAN13, json={"status": "success", "product": product})

    fetched = client.get(f"/barcode/{_EAN13}").json()
    cached = client.get(f"/barcode/{_EAN13}").json()

    assert fetched["brand"] == cached["brand"] == "Mahou"
    assert (fetched["name"], cached["name"]) == (served, served)


def test_falls_back_to_product_name_when_no_es_name(client: TestClient, httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=_OFF_URL_EAN13, json=OFF_NO_ES_NAME)
    data = client.get("/barcode/8411327122016").json()
    assert data["name"] == "Generic Beer"
    assert data["brand"] == "NoBrand"
    assert data["stores"] == []


def test_returns_404_when_not_found_on_any_site(client: TestClient, httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=_OFF_URL_EAN13, json=OFF_NOT_FOUND)
    httpx_mock.add_response(url=_OBF_URL_EAN13, json=OFF_NOT_FOUND)
    httpx_mock.add_response(url=_OPF_URL_EAN13, json=OFF_NOT_FOUND)
    httpx_mock.add_response(url=_OPFF_URL_EAN13, json=OFF_NOT_FOUND)
    assert client.get(f"/barcode/{_EAN13}").status_code == 404


def test_falls_back_to_beauty_site_when_food_not_found(client: TestClient, httpx_mock: HTTPXMock):
    beauty_product = {
        "status": "success",
        "product": {"product_name": "Nivea Cream", "brands": "Nivea", "stores": None},
    }
    httpx_mock.add_response(url=_OFF_URL_EAN13, json=OFF_NOT_FOUND)
    httpx_mock.add_response(url=_OBF_URL_EAN13, json=beauty_product)
    data = client.get(f"/barcode/{_EAN13}").json()
    assert data["name"] == "Nivea Cream"
    assert data["brand"] == "Nivea"


def test_falls_back_after_unreachable_site(client: TestClient, httpx_mock: HTTPXMock):
    httpx_mock.add_exception(httpx.ConnectError("unreachable"), url=_OFF_URL_EAN13)
    httpx_mock.add_response(url=_OBF_URL_EAN13, json=OFF_MAHOU)
    data = client.get(f"/barcode/{_EAN13}").json()
    assert data["name"] == "Cerveza especial"


def test_returns_503_when_all_sites_unreachable(
    client: TestClient, httpx_mock: HTTPXMock, session: Session
):
    for url in (_OFF_URL_EAN13, _OBF_URL_EAN13, _OPF_URL_EAN13, _OPFF_URL_EAN13):
        httpx_mock.add_exception(httpx.ConnectError("unreachable"), url=url)
    assert client.get(f"/barcode/{_EAN13}").status_code == 503
    assert session.exec(select(BarcodeCache)).first() is None


def test_a_rate_limit_stops_the_round_and_is_a_503(
    client: TestClient, httpx_mock: HTTPXMock, session: Session
):
    httpx_mock.add_response(
        url=_OFF_URL_EAN13, status_code=429, json={"status": "failure", "error": "rate_limited"}
    )
    assert client.get(f"/barcode/{_EAN13}").status_code == 503
    assert len(httpx_mock.get_requests()) == 1
    assert session.exec(select(BarcodeCache)).first() is None


def test_a_server_error_with_no_site_finding_it_is_a_503(client: TestClient, httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=_OFF_URL_EAN13, json=OFF_NOT_FOUND)
    httpx_mock.add_response(url=_OBF_URL_EAN13, status_code=500)
    httpx_mock.add_response(url=_OPF_URL_EAN13, json=OFF_NOT_FOUND)
    httpx_mock.add_response(url=_OPFF_URL_EAN13, json=OFF_NOT_FOUND)
    assert client.get(f"/barcode/{_EAN13}").status_code == 503


def test_a_body_that_is_not_json_tries_the_next_site(client: TestClient, httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=_OFF_URL_EAN13, text="<html>Mantenimiento</html>")
    httpx_mock.add_response(url=_OBF_URL_EAN13, json=OFF_MAHOU)
    assert client.get(f"/barcode/{_EAN13}").json()["name"] == "Cerveza especial"


def test_every_site_failing_with_a_server_error_is_a_503(
    client: TestClient, httpx_mock: HTTPXMock, session: Session
):
    for url in (_OFF_URL_EAN13, _OBF_URL_EAN13, _OPF_URL_EAN13, _OPFF_URL_EAN13):
        httpx_mock.add_response(url=url, status_code=502)
    assert client.get(f"/barcode/{_EAN13}").status_code == 503
    assert session.exec(select(BarcodeCache)).first() is None


def test_a_rate_limit_after_a_server_error_stops_the_round(
    client: TestClient, httpx_mock: HTTPXMock
):
    httpx_mock.add_response(url=_OFF_URL_EAN13, status_code=500)
    httpx_mock.add_response(url=_OBF_URL_EAN13, status_code=429)
    assert client.get(f"/barcode/{_EAN13}").status_code == 503
    assert len(httpx_mock.get_requests()) == 2


def test_every_site_answering_html_is_a_503_not_a_404(client: TestClient, httpx_mock: HTTPXMock):
    for url in (_OFF_URL_EAN13, _OBF_URL_EAN13, _OPF_URL_EAN13, _OPFF_URL_EAN13):
        httpx_mock.add_response(url=url, text="<html>Mantenimiento</html>")
    assert client.get(f"/barcode/{_EAN13}").status_code == 503


def test_a_blocked_request_is_a_503_not_a_404(client: TestClient, httpx_mock: HTTPXMock):
    for url in (_OFF_URL_EAN13, _OBF_URL_EAN13, _OPF_URL_EAN13, _OPFF_URL_EAN13):
        httpx_mock.add_response(url=url, status_code=403, text="Forbidden")
    assert client.get(f"/barcode/{_EAN13}").status_code == 503


def test_json_that_is_not_an_object_is_a_503(client: TestClient, httpx_mock: HTTPXMock):
    for url in (_OFF_URL_EAN13, _OBF_URL_EAN13, _OPF_URL_EAN13, _OPFF_URL_EAN13):
        httpx_mock.add_response(url=url, json=["no", "es", "un", "objeto"])
    assert client.get(f"/barcode/{_EAN13}").status_code == 503


def test_a_server_error_falls_back_to_the_next_site(client: TestClient, httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=_OFF_URL_EAN13, status_code=503)
    httpx_mock.add_response(url=_OBF_URL_EAN13, json=OFF_MAHOU)
    assert client.get(f"/barcode/{_EAN13}").json()["name"] == "Cerveza especial"


def test_an_unavailable_off_is_a_503_even_with_a_list_format(
    client: TestClient, httpx_mock: HTTPXMock, session: Session, user: User
):
    list_id = client.post("/lists", json={"name": "Casa"}).json()["id"]
    session.add(
        ListItem(
            list_id=list_id,
            added_by=user.id,
            name="Cerveza",
            ean=_EAN13,
            pack_count=6,
            pack_content=33,
            pack_content_unit="cl",
        )
    )
    session.commit()
    httpx_mock.add_response(url=_OFF_URL_EAN13, status_code=429)
    assert client.get(f"/barcode/{_EAN13}", params={"list_id": list_id}).status_code == 503


def test_cache_hit_skips_off_call(client: TestClient, httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=_OFF_URL_EAN13, json=OFF_MAHOU)
    client.get(f"/barcode/{_EAN13}")

    data = client.get(f"/barcode/{_EAN13}").json()
    assert data["name"] == "Cerveza especial"


def test_stores_empty_list_when_absent(client: TestClient, httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=_OFF_URL_EAN13, json=OFF_NO_ES_NAME)
    data = client.get(f"/barcode/{_EAN13}").json()
    assert data["stores"] == []


def test_parse_stores_dedupes_spelling_variants():
    from app.routers.barcode import _parse_stores

    assert _parse_stores("Carrefour, carrefour ,CARREFOUR") == ["Carrefour"]
    assert _parse_stores("Mercadona, Alcampo") == ["Mercadona", "Alcampo"]
    assert _parse_stores(None) == []


def test_caches_the_package_size(client: TestClient, httpx_mock: HTTPXMock, session: Session):
    httpx_mock.add_response(url=_OFF_URL_EAN13, json=OFF_MAHOU)
    client.get(f"/barcode/{_EAN13}")

    cached = session.exec(select(BarcodeCache).where(BarcodeCache.ean == _EAN13)).one()
    assert cached.quantity == "6 x 33 cl"


def test_caches_the_off_categories(client: TestClient, httpx_mock: HTTPXMock, session: Session):
    httpx_mock.add_response(url=_OFF_URL_EAN13, json=OFF_MAHOU)
    client.get(f"/barcode/{_EAN13}")

    cached = session.exec(select(BarcodeCache).where(BarcodeCache.ean == _EAN13)).one()
    assert cached.categories_tags == ["en:beverages", "en:beers", "de:Other"]
    assert cached.category == "en:beers"


def test_a_product_with_no_categories_caches_an_empty_list(
    client: TestClient, httpx_mock: HTTPXMock, session: Session
):
    httpx_mock.add_response(url=_OFF_URL_EAN13, json=OFF_NO_ES_NAME)
    client.get(f"/barcode/{_EAN13}")

    cached = session.exec(select(BarcodeCache).where(BarcodeCache.ean == _EAN13)).one()
    assert cached.categories_tags == []
    assert cached.category is None


@pytest.mark.parametrize(
    ("fields", "tags", "category"),
    [
        ({"compared_to_category": "en:beers"}, [], "en:beers"),
        ({"categories_tags": ["en:beers"]}, ["en:beers"], None),
    ],
)
def test_the_category_and_the_tags_are_read_apart(
    client: TestClient, httpx_mock: HTTPXMock, session: Session, fields, tags, category
):
    product = {"product_name": "Cerveza", **fields}
    httpx_mock.add_response(url=_OFF_URL_EAN13, json={"status": "success", "product": product})
    client.get(f"/barcode/{_EAN13}")

    cached = session.exec(select(BarcodeCache).where(BarcodeCache.ean == _EAN13)).one()
    assert cached.categories_tags == tags
    assert cached.category == category


def test_sends_the_package_size_as_a_format(client: TestClient, httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=_OFF_URL_EAN13, json=OFF_MAHOU)
    data = client.get(f"/barcode/{_EAN13}").json()
    assert data["pack"] == {"count": 6, "content": 33, "unit": "cl", "container": None}


def test_a_size_that_is_not_plain_sends_no_format(
    client: TestClient, httpx_mock: HTTPXMock, session: Session
):
    session.add(BarcodeCache(ean=_EAN13, name="Agua", quantity="500 g (2 x 250 g)"))
    session.commit()
    assert client.get(f"/barcode/{_EAN13}").json()["pack"] is None


def _product(**fields) -> dict:
    return {"status": "success", "product": fields}


def test_off_is_called_with_our_headers_and_a_timeout(client: TestClient, monkeypatch):
    from app.core.http import HEADERS

    calls = []

    def fake_get(url, **kwargs):
        calls.append(kwargs)
        return httpx.Response(404, json=OFF_NOT_FOUND)

    monkeypatch.setattr("app.services.openfoodfacts_product.httpx.get", fake_get)
    client.get(f"/barcode/{_EAN13}")

    expected = {"params": {"fields": FIELDS}, "headers": HEADERS, "timeout": 5.0}
    assert len(calls) == 4 and all(c == expected for c in calls)


def test_the_older_numeric_found_status_is_accepted(client: TestClient, httpx_mock: HTTPXMock):
    httpx_mock.add_response(
        url=_OFF_URL_EAN13, json={"status": 1, "product": {"product_name": "Pan"}}
    )
    data = client.get(f"/barcode/{_EAN13}").json()
    assert data["name"] == "Pan"
    assert data["brand"] is None


def test_a_found_status_without_a_product_tries_the_next_site(
    client: TestClient, httpx_mock: HTTPXMock
):
    httpx_mock.add_response(url=_OFF_URL_EAN13, json={"status": "success"})
    httpx_mock.add_response(url=_OBF_URL_EAN13, json=_product(product_name="Champú"))
    assert client.get(f"/barcode/{_EAN13}").json()["name"] == "Champú"


def test_a_product_that_is_not_an_object_tries_the_next_site(
    client: TestClient, httpx_mock: HTTPXMock
):
    httpx_mock.add_response(url=_OFF_URL_EAN13, json={"status": 1, "product": None})
    httpx_mock.add_response(url=_OBF_URL_EAN13, json=_product(product_name="Champú"))
    assert client.get(f"/barcode/{_EAN13}").json()["name"] == "Champú"


def test_a_product_with_no_name_tries_the_next_site(client: TestClient, httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=_OFF_URL_EAN13, json=_product(brands="Sin nombre"))
    httpx_mock.add_response(url=_OBF_URL_EAN13, json=_product(product_name="Champú"))
    assert client.get(f"/barcode/{_EAN13}").json()["name"] == "Champú"


def test_the_spanish_generic_name_comes_before_the_generic_one(
    client: TestClient, httpx_mock: HTTPXMock
):
    httpx_mock.add_response(
        url=_OFF_URL_EAN13, json=_product(generic_name_es="Leche", generic_name="Milk")
    )
    assert client.get(f"/barcode/{_EAN13}").json()["name"] == "Leche"


def test_the_generic_name_is_the_last_fallback(client: TestClient, httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=_OFF_URL_EAN13, json=_product(generic_name="Milk"))
    assert client.get(f"/barcode/{_EAN13}").json()["name"] == "Milk"


def test_a_concurrent_request_that_cached_the_ean_first_wins(
    client: TestClient, httpx_mock: HTTPXMock, lose_commit_race
):
    httpx_mock.add_response(url=_OFF_URL_EAN13, json=OFF_MAHOU)
    lose_commit_race(
        BarcodeCache(ean="00000000", name="Otro"), BarcodeCache(ean=_EAN13, name="Suyo")
    )

    data = client.get(f"/barcode/{_EAN13}").json()
    assert data["ean"] == _EAN13
    assert data["name"] == "Suyo"


def test_a_failed_cache_write_with_no_row_to_return_is_a_503(
    client: TestClient, httpx_mock: HTTPXMock, lose_commit_race
):
    httpx_mock.add_response(url=_OFF_URL_EAN13, json=OFF_MAHOU)
    lose_commit_race()

    assert client.get(f"/barcode/{_EAN13}").status_code == 503


def test_list_id_returns_latest_list_format_alongside_off_data(
    client: TestClient, httpx_mock: HTTPXMock, session: Session, user: User
):
    list_id = client.post("/lists", json={"name": "Casa"}).json()["id"]
    other_list_id = client.post("/lists", json={"name": "Trabajo"}).json()["id"]
    now = datetime.now(UTC)
    session.add_all(
        [
            ListItem(
                list_id=list_id,
                added_by=user.id,
                name="Cerveza vieja",
                ean=_EAN13,
                pack_count=12,
                pack_content=33,
                pack_content_unit="cl",
                updated_at=now - timedelta(days=2),
            ),
            ListItem(
                list_id=list_id,
                added_by=user.id,
                name="Cerveza reciente",
                ean=_EAN13,
                pack_count=24,
                pack_content=33,
                pack_content_unit="cl",
                updated_at=now - timedelta(days=1),
            ),
            ListItem(
                list_id=list_id,
                added_by=user.id,
                name="Cerveza sin formato",
                ean=_EAN13,
                updated_at=now,
            ),
            ListItem(
                list_id=other_list_id,
                added_by=user.id,
                name="Cerveza otra lista",
                ean=_EAN13,
                pack_count=4,
                pack_content=50,
                pack_content_unit="cl",
                updated_at=now + timedelta(days=1),
            ),
        ]
    )
    session.commit()
    httpx_mock.add_response(url=_OFF_URL_EAN13, json=OFF_MAHOU)

    data = client.get(f"/barcode/{_EAN13}", params={"list_id": list_id}).json()
    assert data["pack"] == {"count": 6, "content": 33, "unit": "cl", "container": None}
    assert data["list_pack"] == {"count": 24, "content": 33, "unit": "cl", "container": None}


def test_list_id_returns_list_format_on_cache_hit(client: TestClient, session: Session, user: User):
    list_id = client.post("/lists", json={"name": "Casa"}).json()["id"]
    session.add(BarcodeCache(ean=_EAN13, name="Mahou", quantity="6 x 33 cl"))
    session.add(
        ListItem(
            list_id=list_id,
            added_by=user.id,
            name="Mahou",
            ean=_EAN13,
            pack_count=12,
            pack_content=33,
            pack_content_unit="cl",
        )
    )
    session.commit()

    data = client.get(f"/barcode/{_EAN13}", params={"list_id": list_id}).json()
    assert data["name"] == "Mahou"
    assert data["pack"] == {"count": 6, "content": 33, "unit": "cl", "container": None}
    assert data["list_pack"] == {"count": 12, "content": 33, "unit": "cl", "container": None}


def test_list_id_returns_list_format_even_when_off_does_not_know_the_code(
    client: TestClient, httpx_mock: HTTPXMock, session: Session, user: User
):
    list_id = client.post("/lists", json={"name": "Casa"}).json()["id"]
    session.add(
        ListItem(
            list_id=list_id,
            added_by=user.id,
            name="Leche",
            ean=_EAN13,
            pack_count=6,
            pack_content=1,
            pack_content_unit="l",
        )
    )
    session.commit()
    for url in (_OFF_URL_EAN13, _OBF_URL_EAN13, _OPF_URL_EAN13, _OPFF_URL_EAN13):
        httpx_mock.add_response(url=url, json=OFF_NOT_FOUND)

    resp = client.get(f"/barcode/{_EAN13}", params={"list_id": list_id})
    assert resp.status_code == 200
    assert resp.json() == {
        "ean": _EAN13,
        "name": None,
        "brand": None,
        "stores": [],
        "pack": None,
        "list_pack": {"count": 6, "content": 1, "unit": "l", "container": None},
    }


def test_list_id_returns_404_when_neither_off_nor_list_knows_the_code(
    client: TestClient, httpx_mock: HTTPXMock
):
    list_id = client.post("/lists", json={"name": "Casa"}).json()["id"]
    for url in (_OFF_URL_EAN13, _OBF_URL_EAN13, _OPF_URL_EAN13, _OPFF_URL_EAN13):
        httpx_mock.add_response(url=url, json=OFF_NOT_FOUND)

    assert client.get(f"/barcode/{_EAN13}", params={"list_id": list_id}).status_code == 404


def test_list_id_checks_membership_before_lookup(
    client: TestClient, other_client: TestClient, httpx_mock: HTTPXMock
):
    list_id = client.post("/lists", json={"name": "Casa"}).json()["id"]

    assert other_client.get(f"/barcode/{_EAN13}", params={"list_id": list_id}).status_code == 403
    assert client.get(f"/barcode/{_EAN13}", params={"list_id": "missing"}).status_code == 404
    assert httpx_mock.get_requests() == []


def test_list_id_preserves_list_pack_on_concurrent_cache_race(
    client: TestClient, httpx_mock: HTTPXMock, session: Session, user: User, lose_commit_race
):
    list_id = client.post("/lists", json={"name": "Casa"}).json()["id"]
    session.add(
        ListItem(
            list_id=list_id,
            added_by=user.id,
            name="Mahou",
            ean=_EAN13,
            pack_count=12,
            pack_content=33,
            pack_content_unit="cl",
        )
    )
    session.commit()
    httpx_mock.add_response(url=_OFF_URL_EAN13, json=OFF_MAHOU)
    lose_commit_race(BarcodeCache(ean=_EAN13, name="Suyo"))

    data = client.get(f"/barcode/{_EAN13}", params={"list_id": list_id}).json()
    assert data["name"] == "Suyo"
    assert data["list_pack"] == {"count": 12, "content": 33, "unit": "cl", "container": None}
