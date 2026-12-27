from app.schemas.prices import PriceHistoryEntry, PriceHistoryResponse


def test_price_history_response_structure():
    entry = PriceHistoryEntry(
        item_id="i1",
        name="Leche",
        brand=None,
        own=True,
        amount=1.99,
        price_per=None,
        store="Mercadona",
    )
    resp = PriceHistoryResponse(entries=[entry], category=None, store_order=["mercadona"])
    assert len(resp.entries) == 1
    assert resp.entries[0].amount == 1.99


def test_price_history_empty():
    resp = PriceHistoryResponse(entries=[], category=None, store_order=[])
    assert resp.entries == []


def test_price_entry_defaults_is_sin_precio_false():
    entry = PriceHistoryEntry(
        item_id="i1",
        name="Leche",
        brand=None,
        own=True,
        amount=1.99,
        price_per=None,
        store="Mercadona",
    )
    assert entry.is_sin_precio is False


def test_price_entry_allows_null_amount_for_sin_precio():
    entry = PriceHistoryEntry(
        item_id="i1",
        name="Leche",
        brand=None,
        own=True,
        amount=None,
        price_per=None,
        store="Mercadona",
        is_sin_precio=True,
    )
    assert entry.amount is None
    assert entry.is_sin_precio is True
