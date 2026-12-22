import pytest
from rapidfuzz import fuzz
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine

from app.db.models import ListItem, ListMember, ReceiptNameMapping
from app.schemas.receipt import ParsedLine
from app.services import receipt_matcher
from app.services.receipt_mappings import learned_names
from app.services.receipt_matcher import match_lines, normalise


@pytest.fixture
def session():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    SQLModel.metadata.create_all(engine)
    with Session(engine) as s:
        s.add(ListMember(list_id="list-1", user_id="user-1"))
        s.commit()
        yield s


def _match(lines, store, items, session):
    learned = learned_names(
        session,
        list_id="list-1",
        user_id="user-1",
        store=store,
        receipt_names=[line.name for line in lines],
    )
    return match_lines(lines, items, learned)


def _item(item_id: str, name: str, price_store: str | None = None) -> ListItem:
    return ListItem(
        id=item_id,
        list_id="list-1",
        name=name,
        added_by="user-1",
        price_store=price_store,
    )


def _unit(name: str, price: float) -> ParsedLine:
    return ParsedLine(name=name, price_type="UNIT", unit_price=price, line_total=price)


def test_normalise_lowercases():
    assert normalise("BEBIDA ALMENDRAS") == "bebida almendras"


def test_normalise_strips_accents():
    assert normalise("Bebída") == "bebida"


def test_normalise_strips_leading_quantity():
    assert normalise("2 BOLSA PLASTICO") == "bolsa plastico"


def test_normalise_collapses_whitespace():
    assert normalise("  pan   de  molde  ") == "pan de molde"


def test_a_line_carries_the_format_its_name_prints(session):
    items = [_item("i1", "Agua mineral")]
    matched, unmatched = _match(
        [_unit("AGUA MINERAL 6X1.5L", 3.0), _unit("CERVEZA 6X33CL", 4.0)], None, items, session
    )
    assert matched[0].pack is not None
    assert matched[0].pack.model_dump() == {
        "count": 6,
        "content": 1.5,
        "unit": "l",
        "container": None,
    }
    assert unmatched[0].pack is not None
    assert unmatched[0].pack.model_dump() == {
        "count": 6,
        "content": 33,
        "unit": "cl",
        "container": None,
    }


def test_a_line_without_one_plain_format_carries_none(session):
    _, unmatched = _match(
        [_unit("PAN DE MOLDE", 1.5), _unit("AGUA 1,5L Y 500ML", 1.0)], None, [], session
    )
    assert [line.pack for line in unmatched] == [None, None]


def test_match_via_fuzzy(session):
    items = [_item("item-1", "Bebida de almendra 0% azúcares")]
    matched, unmatched = _match([_unit("BEBIDA ALMENDRAS 0%", 1.15)], "Mercadona", items, session)
    assert len(matched) == 1
    assert matched[0].item_id == "item-1"
    assert matched[0].unit_price == pytest.approx(1.15)
    assert matched[0].price_type == "UNIT"
    assert len(unmatched) == 0


def test_unmatched_when_score_too_low(session):
    items = [_item("item-1", "Bebida de almendra")]
    matched, unmatched = _match([_unit("XXXXXX ZZZZ", 9.99)], "Mercadona", items, session)
    assert len(matched) == 0
    assert len(unmatched) == 1
    assert unmatched[0].receipt_name == "XXXXXX ZZZZ"


def test_mapping_lookup_takes_priority(session):
    mapping = ReceiptNameMapping(
        id="map-1",
        store="mercadona",
        receipt_name="mani dulce",
        item_name="Maní dulce",
        confirmed_by="user-1",
    )
    session.add(mapping)
    session.commit()

    items = [_item("item-1", "Maní dulce"), _item("item-2", "Frutos secos mix")]
    matched, unmatched = _match([_unit("MANI DULCE", 3.15)], "Mercadona", items, session)
    assert len(matched) == 1
    assert matched[0].item_id == "item-1"


def test_mapping_lookup_folds_store_spelling_variants(session):
    mapping = ReceiptNameMapping(
        id="map-1",
        store="ahorramas",
        receipt_name="mani dulce",
        item_name="Maní dulce",
        confirmed_by="user-1",
    )
    session.add(mapping)
    session.commit()

    items = [_item("item-1", "Maní dulce"), _item("item-2", "Frutos secos mix")]
    matched, unmatched = _match([_unit("MANI DULCE", 3.15)], "AHORRAMAS", items, session)
    assert len(matched) == 1
    assert matched[0].item_id == "item-1"


def test_mapping_resolves_item_across_casing_where_fuzzy_cannot(session):
    mapping = ReceiptNameMapping(
        id="map-1",
        store="mercadona",
        receipt_name="d.creme selection",
        item_name="BOMBONES SURTIDOS",
        confirmed_by="user-1",
    )
    session.add(mapping)
    session.commit()

    items = [_item("item-1", "Bombones surtidos")]
    matched, unmatched = _match([_unit("D.CREME SELECTION", 4.50)], "Mercadona", items, session)
    assert len(matched) == 1
    assert matched[0].item_id == "item-1"
    assert len(unmatched) == 0


def test_kilogram_line_carries_quantity(session):
    items = [_item("item-1", "Bacon lonchas")]
    line = ParsedLine(
        name="BACON LONCHAS",
        price_type="KILOGRAM",
        unit_price=11.40,
        quantity=0.202,
        line_total=2.30,
    )
    matched, unmatched = _match([line], "Mercadona", items, session)
    assert matched[0].price_type == "KILOGRAM"
    assert matched[0].unit_price == pytest.approx(11.40)
    assert matched[0].quantity == pytest.approx(0.202)
    assert matched[0].line_total == pytest.approx(2.30)


def test_fuzzy_match_prefers_most_recent_duplicate(session):
    items = [_item("item-recent", "Leche"), _item("item-old", "Leche")]
    matched, unmatched = _match([_unit("LECHE", 1.10)], "Mercadona", items, session)
    assert len(matched) == 1
    assert matched[0].item_id == "item-recent"
    assert len(unmatched) == 0


def test_mapping_lookup_prefers_most_recent_duplicate(session):
    mapping = ReceiptNameMapping(
        id="map-1",
        store="mercadona",
        receipt_name="leche",
        item_name="Leche",
        confirmed_by="user-1",
    )
    session.add(mapping)
    session.commit()

    items = [_item("item-recent", "Leche"), _item("item-old", "Leche")]
    matched, unmatched = _match([_unit("LECHE", 1.10)], "Mercadona", items, session)
    assert len(matched) == 1
    assert matched[0].item_id == "item-recent"


def test_mapping_lookup_dedupes_case_and_accent_duplicates(session):
    mapping = ReceiptNameMapping(
        id="map-1",
        store="mercadona",
        receipt_name="leche",
        item_name="leche",
        confirmed_by="user-1",
    )
    session.add(mapping)
    session.commit()

    items = [_item("item-first", "Leche"), _item("item-second", "leche")]
    matched, unmatched = _match([_unit("LECHE", 1.10)], "Mercadona", items, session)
    assert len(matched) == 1
    assert matched[0].item_id == "item-first"
    assert len(unmatched) == 0


def test_multi_line_carries_quantity(session):
    items = [_item("item-1", "Yogur natural")]
    line = ParsedLine(
        name="YOGUR NATURAL",
        price_type="MULTI",
        unit_price=0.95,
        quantity=3,
        line_total=2.85,
    )
    matched, unmatched = _match([line], "Mercadona", items, session)
    assert matched[0].price_type == "MULTI"
    assert matched[0].unit_price == pytest.approx(0.95)
    assert matched[0].quantity == 3
    assert matched[0].line_total == pytest.approx(2.85)


def test_negative_line_never_matches(session):
    items = [_item("item-1", "Promocion")]
    matched, unmatched = _match([_unit("PROMOCION", -1.20)], "Mercadona", items, session)
    assert len(matched) == 0
    assert len(unmatched) == 1
    assert unmatched[0].line_total == pytest.approx(-1.20)


def test_negative_line_skips_mappings_too(session):
    mapping = ReceiptNameMapping(
        id="map-1",
        store="mercadona",
        receipt_name="promocion",
        item_name="Bebida de coco",
        confirmed_by="user-1",
    )
    session.add(mapping)
    session.commit()

    items = [_item("item-1", "Bebida de coco")]
    matched, unmatched = _match([_unit("PROMOCION", -1.20)], "Mercadona", items, session)
    assert len(matched) == 0
    assert len(unmatched) == 1


def test_repeated_lines_claim_one_item_each(session):
    items = [_item("item-1", "Filete pechuga certificada")]
    lines = [
        _unit("FILETE PECHUGA CERTIFICADA", 6.26),
        _unit("FILETE PECHUGA CERTIFICADA", 5.72),
        _unit("FILETE PECHUGA CERTIFICADA", 5.99),
    ]
    matched, unmatched = _match(lines, "Mercadona", items, session)
    assert [m.item_id for m in matched] == ["item-1"]
    assert matched[0].unit_price == pytest.approx(6.26)
    assert [u.unit_price for u in unmatched] == pytest.approx([5.72, 5.99])


def test_repeated_lines_pair_with_same_named_items_in_order(session):
    items = [_item("item-a", "Filete pechuga"), _item("item-b", "Filete pechuga")]
    lines = [_unit("FILETE PECHUGA", 6.26), _unit("FILETE PECHUGA", 5.72)]
    matched, unmatched = _match(lines, "Mercadona", items, session)
    assert [m.item_id for m in matched] == ["item-a", "item-b"]
    assert unmatched == []


def test_mapping_skips_an_item_already_claimed(session):
    session.add(
        ReceiptNameMapping(
            id="map-1",
            store="mercadona",
            receipt_name="leche",
            item_name="Leche",
            confirmed_by="user-1",
        )
    )
    session.commit()

    items = [_item("item-1", "Leche")]
    matched, unmatched = _match(
        [_unit("LECHE", 1.10), _unit("LECHE", 1.10)], "Mercadona", items, session
    )
    assert [m.item_id for m in matched] == ["item-1"]
    assert len(unmatched) == 1


def test_a_mapping_learned_before_formats_left_names_still_matches(session):
    session.add(
        ReceiptNameMapping(
            store="mercadona",
            receipt_name="agua min 6x1.5",
            item_name="Agua mineral 6x1,5L",
            confirmed_by="user-1",
        )
    )
    session.commit()

    items = [_item("item-1", "Agua mineral"), _item("item-2", "Leche")]
    matched, _ = _match([_unit("AGUA MIN 6X1.5", 2.10)], "Mercadona", items, session)
    assert [m.item_id for m in matched] == ["item-1"]


def test_a_line_just_under_the_threshold_suggests_its_closest_item(session):
    items = [_item("pan", "Pan cristalino integral")]
    matched, unmatched = _match([_unit("Pan Cristal 100% Integr. Real", 2.1)], None, items, session)
    assert matched == []
    assert unmatched[0].suggested_item_id == "pan"


def test_a_line_far_from_every_item_suggests_nothing(session):
    items = [_item("batata", "Batata")]
    _, unmatched = _match([_unit("Patata Grande", 1.5)], None, items, session)
    assert unmatched[0].suggested_item_id is None


def test_a_score_exactly_at_the_match_threshold_matches(session, monkeypatch):
    receipt, name = "Pan Cristal 100% Integr. Real", "Pan cristalino integral"
    score = fuzz.token_sort_ratio(normalise(receipt), normalise(name))
    monkeypatch.setattr(receipt_matcher, "MATCH_THRESHOLD", score)
    matched, unmatched = _match([_unit(receipt, 2.1)], None, [_item("pan", name)], session)
    assert [m.item_id for m in matched] == ["pan"]
    assert unmatched == []


def test_an_item_already_claimed_is_not_suggested(session):
    items = [_item("pan", "Pan cristalino integral")]
    matched, unmatched = _match(
        [_unit("Pan cristalino integral", 2.1), _unit("Pan Cristal 100% Integr. Real", 2.1)],
        None,
        items,
        session,
    )
    assert matched[0].item_id == "pan"
    assert unmatched[0].suggested_item_id is None


def test_a_negative_line_suggests_nothing(session):
    items = [_item("pan", "Pan cristalino integral")]
    line = ParsedLine(
        name="Pan Cristal 100% Integr. Real", price_type="UNIT", unit_price=-2.1, line_total=-2.1
    )
    _, unmatched = _match([line], None, items, session)
    assert unmatched[0].suggested_item_id is None


def test_a_score_exactly_at_the_suggest_threshold_suggests(session, monkeypatch):
    score = fuzz.token_sort_ratio("patata grande", "batata")
    monkeypatch.setattr(receipt_matcher, "SUGGEST_THRESHOLD", score)
    _, unmatched = _match([_unit("Patata Grande", 1.5)], None, [_item("batata", "Batata")], session)
    assert unmatched[0].suggested_item_id == "batata"


def test_the_next_learned_name_is_tried_when_the_first_is_not_free():
    items = [_item("item-1", "Lejía")]
    matched, _ = match_lines([_unit("LCHE ENT", 1.1)], items, {"lche ent": ["leche", "lejia"]})
    assert [m.item_id for m in matched] == ["item-1"]


def test_a_learned_match_keeps_the_lines_quantity_and_format():
    line = ParsedLine(
        name="AG MIN 6X1.5L", price_type="MULTI", unit_price=3, quantity=2, line_total=6
    )
    learned = {normalise(line.name): ["agua"]}
    matched, _ = match_lines([line], [_item("item-1", "Agua")], learned)
    assert matched[0].quantity == 2
    assert matched[0].pack is not None
    assert matched[0].pack.count == 6
