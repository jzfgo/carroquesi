from fastapi.testclient import TestClient
from sqlmodel import Session


def test_suggestions_returns_matching_names(client: TestClient):
    lst = client.post("/lists", json={"name": "List"}).json()
    client.post(f"/lists/{lst['id']}/items", json={"name": "Milk", "brand": "Pascual"})
    client.post(f"/lists/{lst['id']}/items", json={"name": "Mineral Water"})
    client.post(f"/lists/{lst['id']}/items", json={"name": "Bread"})

    response = client.get("/suggestions?q=mi")
    assert response.status_code == 200
    names = [s["name"] for s in response.json()]
    assert "Milk" in names
    assert "Mineral Water" in names
    assert "Bread" not in names


def test_suggestions_ignore_accents_both_ways(client: TestClient):
    lst = client.post("/lists", json={"name": "List"}).json()
    client.post(f"/lists/{lst['id']}/items", json={"name": "Pimentón"})
    client.post(f"/lists/{lst['id']}/items", json={"name": "Platano"})

    assert [s["name"] for s in client.get("/suggestions?q=pimen").json()] == ["Pimentón"]
    assert [s["name"] for s in client.get("/suggestions?q=PIMENTÓ").json()] == ["Pimentón"]
    assert [s["name"] for s in client.get("/suggestions?q=plá").json()] == ["Platano"]


def test_suggestions_of_only_accent_marks_or_spaces_answer_empty(client: TestClient):
    lst = client.post("/lists", json={"name": "List"}).json()
    client.post(f"/lists/{lst['id']}/items", json={"name": "Pimentón"})

    for q in ("́", "   ", " ́ "):
        response = client.get("/suggestions", params={"q": q})
        assert response.status_code == 200
        assert response.json() == [], repr(q)


def test_suggestions_merge_accent_variants_newest_wins(client: TestClient):
    home = client.post("/lists", json={"name": "Home"}).json()
    away = client.post("/lists", json={"name": "Away"}).json()
    client.post(f"/lists/{home['id']}/items", json={"name": "pimenton"})
    client.post(f"/lists/{away['id']}/items", json={"name": "Pimentón", "brand": "La Vera"})

    suggestions = client.get("/suggestions?q=pim").json()
    assert [(s["name"], s["brand"]) for s in suggestions] == [("Pimentón", "La Vera")]


def test_suggestions_includes_hints(client: TestClient):
    lst = client.post("/lists", json={"name": "List"}).json()
    client.post(
        f"/lists/{lst['id']}/items",
        json={"name": "Milk", "brand": "Pascual", "stores": ["Mercadona"]},
    )

    response = client.get("/suggestions?q=Milk")
    assert response.status_code == 200
    suggestion = next(s for s in response.json() if s["name"] == "Milk")
    assert suggestion["brand"] == "Pascual"
    assert suggestion["stores"] == ["Mercadona"]


def test_suggestions_returns_multiple_stores(client: TestClient):
    lst = client.post("/lists", json={"name": "List"}).json()
    client.post(
        f"/lists/{lst['id']}/items",
        json={"name": "Milk", "stores": ["Mercadona", "Carrefour"]},
    )

    response = client.get("/suggestions?q=Milk")
    assert response.status_code == 200
    suggestion = next(s for s in response.json() if s["name"] == "Milk")
    assert suggestion["stores"] == ["Mercadona", "Carrefour"]


def test_suggestions_limited_to_current_membership(
    client: TestClient, other_client: TestClient, session: Session
):
    client.post("/lists", json={"name": "Mine"})
    other_lst = other_client.post("/lists", json={"name": "Other"}).json()
    other_client.post(f"/lists/{other_lst['id']}/items", json={"name": "SecretItem"})

    response = client.get("/suggestions?q=Secret")
    names = [s["name"] for s in response.json()]
    assert "SecretItem" not in names


def test_polling_updated_at(client: TestClient):
    lst = client.post("/lists", json={"name": "Polling Test"}).json()
    response = client.get(f"/lists/{lst['id']}/updated-at")
    assert response.status_code == 200
    assert "updated_at" in response.json()


def test_polling_updated_at_changes_after_item_add(client: TestClient):
    import time

    lst = client.post("/lists", json={"name": "Polling Test"}).json()
    before = client.get(f"/lists/{lst['id']}/updated-at").json()["updated_at"]
    time.sleep(0.01)
    client.post(f"/lists/{lst['id']}/items", json={"name": "New Item"})
    after = client.get(f"/lists/{lst['id']}/updated-at").json()["updated_at"]
    assert after > before


def test_suggestions_give_an_empty_store_list_for_a_row_without_one(
    client: TestClient, session: Session, user
):
    from app.db.models import ListItem

    lst = client.post("/lists", json={"name": "List"}).json()
    session.add(ListItem(list_id=lst["id"], name="Miel", added_by=user.id, stores=None))  # ty: ignore[invalid-argument-type]
    session.commit()

    [miel] = client.get("/suggestions?q=mi").json()
    assert miel["stores"] == []


def test_suggestions_answer_at_most_ten(client: TestClient):
    lst = client.post("/lists", json={"name": "List"}).json()
    for n in range(11):
        client.post(f"/lists/{lst['id']}/items", json={"name": f"Pan {n:02}"})

    names = [s["name"] for s in client.get("/suggestions?q=pan").json()]
    assert names == [f"Pan {n:02}" for n in range(10)]


def test_suggestions_escape_like_wildcards(client: TestClient):
    lst = client.post("/lists", json={"name": "List"}).json()
    client.post(f"/lists/{lst['id']}/items", json={"name": "100% Zumos"})
    client.post(f"/lists/{lst['id']}/items", json={"name": "1000 Hojas"})
    client.post(f"/lists/{lst['id']}/items", json={"name": "A_B"})
    client.post(f"/lists/{lst['id']}/items", json={"name": "AXB"})

    assert [s["name"] for s in client.get("/suggestions", params={"q": "100%"}).json()] == [
        "100% Zumos"
    ]
    assert [s["name"] for s in client.get("/suggestions", params={"q": "a_"}).json()] == ["A_B"]


def test_suggestions_follow_item_renames(client: TestClient):
    lst = client.post("/lists", json={"name": "List"}).json()
    item = client.post(f"/lists/{lst['id']}/items", json={"name": "Leche"}).json()

    client.patch(f"/lists/{lst['id']}/items/{item['id']}", json={"name": "Yogur griego"})

    assert client.get("/suggestions?q=lech").json() == []
    assert [s["name"] for s in client.get("/suggestions?q=yog").json()] == ["Yogur griego"]


def test_suggestions_prefer_most_recent_created_at_over_insertion_order(
    client: TestClient, session: Session, user
):
    from datetime import UTC, datetime, timedelta

    from app.db.models import ListItem

    lst = client.post("/lists", json={"name": "List"}).json()
    now = datetime.now(UTC)
    session.add(
        ListItem(
            list_id=lst["id"],
            name="pimenton",
            brand="Vieja",
            added_by=user.id,
            created_at=now - timedelta(days=5),
        )
    )
    session.add(
        ListItem(
            list_id=lst["id"],
            name="Pimentón",
            brand="Nueva",
            added_by=user.id,
            created_at=now,
        )
    )
    session.commit()

    [hit] = client.get("/suggestions?q=pim").json()
    assert (hit["name"], hit["brand"]) == ("Pimentón", "Nueva")
