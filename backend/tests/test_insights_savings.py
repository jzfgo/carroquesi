from datetime import date

import pytest

from app.services.insights.data import month_bounds
from app.services.insights.savings import SavingsThresholds, cheaper_elsewhere
from tests.insights_factory import MADRID, line, trip, window

MONTH = "2026-10"
MONTH_END = month_bounds(MONTH, MADRID)[1]

LITRE = (1, 1.0, "l", None)
BRIK = (1, 1.0, "l", "brik")
BOTTLE = (1, 1.0, "l", "botella")
BOTTLE_1500 = (1, 1.5, "l", None)
WEIGHED: dict = {"basis": "kg", "measure": "kg", "pack": None}


def _bought(
    name: str,
    price: float,
    qty: float,
    days: list[str],
    store="Mercadona",
    basis="l",
    pack: tuple | None = LITRE,
    **kw,
):
    trips, lines = [], []
    for day in days:
        t = trip(day, store)
        trips.append(t)
        lines.append(line(t, name, price * qty, unit_price=price, basis=basis, pack=pack, **kw))
    return trips, lines


def _report(*parts, **th):
    trips = [t for p in parts for t in p[0]]
    lines = [x for p in parts for x in p[1]]
    return cheaper_elsewhere(window(trips, lines), MONTH, MONTH_END, SavingsThresholds(**th))


THREE_MONTHS = ["2026-08-10", "2026-09-10", "2026-10-10"]


def test_a_cheaper_price_at_another_chain_is_suggested():
    paid = _bought("Leche", 1.20, 10, THREE_MONTHS)
    seen = _bought("Leche", 1.05, 1, ["2026-10-11"], store="Ahorramas")

    (s,) = _report(paid, seen).suggestions

    assert (s.paid_store, s.cheaper_store) == ("Mercadona", "Ahorramas")
    assert (s.paid_price, s.cheaper_price) == (1.20, 1.05)
    assert s.saving_pct == pytest.approx(0.125)
    assert s.cheaper_seen_at == date(2026, 10, 11)
    assert s.monthly_eur == pytest.approx(0.15 * 31 * 30 / 90)


def test_a_small_percentage_gap_is_not_suggested():
    paid = _bought("Leche", 1.20, 10, THREE_MONTHS)
    seen = _bought("Leche", 1.104, 1, ["2026-10-11"], store="Ahorramas")

    assert _report(paid, seen).suggestions == []


def test_a_small_monthly_saving_is_not_suggested():
    paid = _bought("Leche", 1.20, 1, THREE_MONTHS)
    seen = _bought("Leche", 1.00, 1, ["2026-10-11"], store="Ahorramas")

    assert _report(paid, seen).suggestions == []


def test_weighed_lines_need_no_format():
    paid = _bought("Solomillo", 15.0, 1, THREE_MONTHS, **WEIGHED)
    seen = _bought("Solomillo", 13.0, 1, ["2026-09-01"], store="Ahorramas", **WEIGHED)
    seen2 = _bought("Solomillo", 10.0, 1, ["2026-10-01"], store="Ahorramas", **WEIGHED)

    (s,) = _report(paid, seen, seen2).suggestions

    assert (s.basis, s.cheaper_price) == ("kg", 10.0)


@pytest.mark.parametrize("other", [BOTTLE_1500, BRIK, BOTTLE, (6, 1.0, "l", None), None])
def test_another_format_elsewhere_is_not_a_cheaper_store(other):
    paid = _bought("Leche", 1.20, 10, THREE_MONTHS)
    seen = _bought("Leche", 0.60, 1, ["2026-10-11"], store="Ahorramas", pack=other)

    assert _report(paid, seen).suggestions == []


def test_two_containers_of_one_size_are_two_formats():
    paid = _bought("Leche", 1.20, 10, THREE_MONTHS, pack=BRIK)
    seen = _bought("Leche", 0.60, 1, ["2026-10-11"], store="Ahorramas", pack=BOTTLE)

    assert _report(paid, seen).suggestions == []


def test_one_container_in_one_size_is_compared():
    paid = _bought("Leche", 1.20, 10, THREE_MONTHS, pack=BRIK)
    seen = _bought("Leche", 1.05, 1, ["2026-10-11"], store="Ahorramas", pack=BRIK)

    assert len(_report(paid, seen).suggestions) == 1


def test_lines_with_no_format_are_never_compared():
    paid = _bought("Pan", 2.00, 10, THREE_MONTHS, basis="unit", pack=None)
    seen = _bought("Pan", 1.00, 1, ["2026-10-11"], store="Ahorramas", basis="unit", pack=None)

    assert _report(paid, seen).suggestions == []


def test_a_line_with_no_format_does_not_hide_the_ones_that_have_it():
    loose = _bought("Leche", 1.20, 1, ["2026-08-01"], basis="unit", pack=None)
    paid = _bought("Leche", 1.20, 10, THREE_MONTHS)
    seen = _bought("Leche", 1.05, 1, ["2026-10-11"], store="Ahorramas")

    assert len(_report(loose, paid, seen).suggestions) == 1


def test_a_unit_count_meets_only_the_same_count():
    dozen, ten = (12, None, None, None), (10, None, None, None)
    paid = _bought("Huevos", 0.30, 60, THREE_MONTHS, basis="ud", pack=dozen)
    same = _bought("Huevos", 0.25, 12, ["2026-10-11"], store="Ahorramas", basis="ud", pack=dozen)
    other = _bought("Huevos", 0.10, 10, ["2026-10-12"], store="Lidl", basis="ud", pack=ten)

    (s,) = _report(paid, same, other).suggestions

    assert (s.basis, s.cheaper_store) == ("ud", "Ahorramas")


def test_a_saving_counts_only_the_quantity_bought_in_that_format():
    paid = _bought("Leche", 1.20, 10, THREE_MONTHS)
    other = _bought("Leche", 1.20, 50, THREE_MONTHS, pack=BOTTLE_1500)
    seen = _bought("Leche", 1.05, 1, ["2026-10-11"], store="Ahorramas")

    (s,) = _report(paid, other, seen).suggestions

    assert s.monthly_eur == pytest.approx(0.15 * 31 * 30 / 90)


def test_a_weighed_line_never_meets_a_pack_priced_per_kg():
    paid = _bought("Queso", 6.00, 3, THREE_MONTHS, **WEIGHED)
    half_kilo = (1, 0.5, "kg", None)
    seen = _bought("Queso", 2.00, 1, ["2026-10-11"], store="Ahorramas", basis="kg", pack=half_kilo)

    assert _report(paid, seen).suggestions == []


def test_spelling_variants_of_one_store_are_not_another_chain():
    paid = _bought("Leche", 1.20, 10, THREE_MONTHS, store="Ahorramas")
    seen = _bought("Leche", 0.90, 1, ["2026-10-11"], store="AhorraMas")

    assert _report(paid, seen).suggestions == []


def test_an_observation_outside_the_window_is_ignored():
    paid = _bought("Leche", 1.20, 10, THREE_MONTHS)
    seen = _bought("Leche", 0.90, 1, ["2026-07-20"], store="Ahorramas")

    assert _report(paid, seen).suggestions == []


def test_a_product_not_bought_this_month_is_not_suggested():
    paid = _bought("Leche", 1.20, 10, ["2026-08-10", "2026-09-10"])
    seen = _bought("Leche", 0.90, 1, ["2026-10-11"], store="Ahorramas")

    assert _report(paid, seen).suggestions == []


def test_at_most_five_suggestions_best_saving_first():
    parts = []
    for i in range(7):
        name = f"Producto {i}"
        parts.append(_bought(name, 2.00, 10 + i, THREE_MONTHS))
        parts.append(_bought(name, 1.50, 1, ["2026-10-11"], store="Ahorramas"))

    suggestions = _report(*parts).suggestions

    assert [s.name for s in suggestions] == [f"Producto {i}" for i in (6, 5, 4, 3, 2)]


def test_the_thresholds_are_reported_and_configurable():
    paid = _bought("Leche", 1.20, 20, THREE_MONTHS)
    seen = _bought("Leche", 1.104, 1, ["2026-10-11"], store="Ahorramas")

    report = _report(paid, seen, min_saving_pct=0.05)

    assert len(report.suggestions) == 1
    assert report.thresholds.min_saving_pct == 0.05


def test_a_reduced_price_elsewhere_is_not_a_cheaper_store():
    paid = _bought("Filete", 18.00, 1, THREE_MONTHS, **WEIGHED)
    seen = _bought("Filete", 14.40, 1, ["2026-10-11"], store="Ahorramas", reduced=True, **WEIGHED)

    assert _report(paid, seen).suggestions == []


def test_a_reduced_price_paid_here_is_not_compared():
    paid = _bought("Filete", 9.00, 2, ["2026-10-10"], reduced=True, **WEIGHED)
    seen = _bought("Filete", 7.00, 1, ["2026-10-11"], store="Ahorramas", **WEIGHED)

    assert _report(paid, seen).suggestions == []
