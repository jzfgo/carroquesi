from datetime import date

import pytest

from app.services.receipt_date import plausible_day

TODAY = date(2026, 11, 4)


@pytest.mark.parametrize(
    ("read", "expected"),
    [
        (date(2026, 11, 4), date(2026, 11, 4)),
        (date(2026, 10, 30), date(2026, 10, 30)),
        (date(2026, 8, 6), date(2026, 8, 6)),
        (date(2020, 10, 30), date(2026, 10, 30)),
        (date(2062, 10, 30), date(2026, 10, 30)),
        (date(2027, 11, 1), date(2026, 11, 1)),
        (date(2020, 12, 30), None),
        (date(2020, 3, 15), None),
        (date(2026, 8, 5), None),
        (date(2026, 11, 5), None),
    ],
)
def test_plausible_day(read, expected):
    assert plausible_day(read, TODAY) == expected


def test_repairs_into_the_previous_year_across_new_year():
    assert plausible_day(date(2020, 12, 30), date(2026, 1, 3)) == date(2025, 12, 30)


def test_29_february_skips_a_year_without_it():
    assert plausible_day(date(2024, 2, 29), date(2026, 3, 1)) is None
    assert plausible_day(date(2024, 2, 29), date(2028, 3, 1)) == date(2028, 2, 29)
