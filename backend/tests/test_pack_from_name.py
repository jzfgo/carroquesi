import pytest

from app.services.pack_from_name import format_in_name, format_in_quantity


@pytest.mark.parametrize(
    ("name", "stripped", "pack"),
    [
        (
            "Agua mineral 6x1,5L",
            "Agua mineral",
            {"count": 6, "content": 1.5, "unit": "l", "container": None},
        ),
        (
            "Agua mineral 6 x 1.5 l",
            "Agua mineral",
            {"count": 6, "content": 1.5, "unit": "l", "container": None},
        ),
        (
            "Cerveza 12×33cl",
            "Cerveza",
            {"count": 12, "content": 33, "unit": "cl", "container": None},
        ),
        (
            "Atún claro 3x80g",
            "Atún claro",
            {"count": 3, "content": 80, "unit": "g", "container": None},
        ),
        (
            "Leche entera 1L",
            "Leche entera",
            {"count": 1, "content": 1, "unit": "l", "container": None},
        ),
        (
            "Patatas fritas 108g",
            "Patatas fritas",
            {"count": 1, "content": 108, "unit": "g", "container": None},
        ),
        ("Zumo 20cl", "Zumo", {"count": 1, "content": 20, "unit": "cl", "container": None}),
        ("Arroz 1 kg", "Arroz", {"count": 1, "content": 1, "unit": "kg", "container": None}),
        ("Harina 500 gr.", "Harina", {"count": 1, "content": 500, "unit": "g", "container": None}),
        ("Aceite 2 litros", "Aceite", {"count": 1, "content": 2, "unit": "l", "container": None}),
        (
            "Cerveza pack de 6 33cl",
            "Cerveza",
            {"count": 6, "content": 33, "unit": "cl", "container": None},
        ),
        ("Leche pack 6 x 1L", "Leche", {"count": 6, "content": 1, "unit": "l", "container": None}),
        (
            "Yogur natural pack de 4",
            "Yogur natural",
            {"count": 4, "content": None, "unit": None, "container": None},
        ),
        ("Huevos x12", "Huevos", {"count": 12, "content": None, "unit": None, "container": None}),
        ("Huevos  x12", "Huevos", {"count": 12, "content": None, "unit": None, "container": None}),
        ("Pilas 4 uds", "Pilas", {"count": 4, "content": None, "unit": None, "container": None}),
        ("Agua (6x1,5L)", "Agua", {"count": 6, "content": 1.5, "unit": "l", "container": None}),
        ("Agua de 1,5L", "Agua", {"count": 1, "content": 1.5, "unit": "l", "container": None}),
        ("Agua - 1,5L", "Agua", {"count": 1, "content": 1.5, "unit": "l", "container": None}),
        (
            "Tomate 1kg rama",
            "Tomate rama",
            {"count": 1, "content": 1, "unit": "kg", "container": None},
        ),
        (
            "Tomate (bandeja 400g)",
            "Tomate",
            {"count": 1, "content": 400, "unit": "g", "container": "bandeja"},
        ),
        (
            "Papel de horno 19,5x19,5cm (50 unidades)",
            "Papel de horno 19,5x19,5cm",
            {"count": 50, "content": None, "unit": None, "container": None},
        ),
    ],
)
def test_reads_and_strips_a_format(name, stripped, pack):
    assert format_in_name(name) == (stripped, pack)


def _with(container, count=1, content=None, unit=None):
    return {"count": count, "content": content, "unit": unit, "container": container}


@pytest.mark.parametrize(
    ("name", "stripped", "pack"),
    [
        ("Leche entera Brik 1l", "Leche entera", _with("brik", content=1, unit="l")),
        ("Leche entera Brik", "Leche entera", _with("brik")),
        ("Leche entera botella", "Leche entera", _with("botella")),
        ("LECHE ENT BRIK 1L", "LECHE ENT", _with("brik", content=1, unit="l")),
        ("Agua 6x1,5L botellas", "Agua", _with("botella", count=6, content=1.5, unit="l")),
        ("Cerveza 6 latas 33cl", "Cerveza", _with("lata", count=6, content=33, unit="cl")),
        ("Cerveza pack de 6 latas 33cl", "Cerveza", _with("lata", count=6, content=33, unit="cl")),
        ("Garbanzos en bote 400g", "Garbanzos", _with("bote", content=400, unit="g")),
        ("Coca-Cola 33 lata", "Coca-Cola 33", _with("lata")),
        ("Coca-Cola 33 lata 33cl", "Coca-Cola 33", _with("lata", content=33, unit="cl")),
        ("Cerveza 6 latas", "Cerveza", _with("lata", count=6)),
        ("Atún 1 lata", "Atún", _with("lata")),
        ("Agua 1 botella 1,5L", "Agua", _with("botella", content=1.5, unit="l")),
        ("Coca-Cola 21 lata", "Coca-Cola 21", _with("lata")),
        ("Cerveza botellín", "Cerveza", _with("botellín")),
        ("Cerveza BOTELLIN 25cl", "Cerveza", _with("botellín", content=25, unit="cl")),
        ("Aceite garrafa 5 L", "Aceite", _with("garrafa", content=5, unit="l")),
        ("Leche brik entera", "Leche entera", _with("brik")),
        (
            "Botella de agua reutilizable 750ml",
            "Botella de agua reutilizable",
            _with(None, content=750, unit="ml"),
        ),
        ("Agua botella y garrafa 5L", "Agua botella y garrafa", _with(None, content=5, unit="l")),
    ],
)
def test_takes_the_container_out_with_or_without_a_size(name, stripped, pack):
    assert format_in_name(name) == (stripped, pack)


@pytest.mark.parametrize(
    "name",
    [
        "Leche entera",
        "Pizza 4 quesos",
        "Vitamina B12",
        "Yogur 0%",
        "Agua 1,5L y 500ml",
        "Agua 6x1L y 500ml",
        "Agua 6x1L y 4x1L",
        "Cerveza 6x33cl pack de 4",
        "Huevos x6 pack de 12",
        "Servilletas 18 x 18 cm",
        "Servilletas 33 x 33",
        "Servilletas 18  x 18 cm",
        "Servilletas 18\u00a0\u00a0x 18 cm",
        "Huevos camperos 2 x 6",
        "Agua 1.000 ml",
        "1,5L",
        "pack de 6",
        "Algo 0g",
        "Lote 2000 x 1L",
        "Huevos x1",
        "Pack de 6 Cerveza 1 lata",
        "Agua 1 botella 6x1,5L",
        "Agua" + " -" * 200 + " 1L",
        "Botella de agua reutilizable",
        "Bote",
        "Agua botella y garrafa",
        "Cerveza 6 latas pack de 4",
        "Cerveza 6 latas 4x33cl",
    ],
)
def test_leaves_a_name_without_one_format_alone(name):
    assert format_in_name(name) is None


@pytest.mark.parametrize(
    ("quantity", "pack"),
    [
        ("1,5 L", {"count": 1, "content": 1.5, "unit": "l", "container": None}),
        ("500 g", {"count": 1, "content": 500, "unit": "g", "container": None}),
        ("500g", {"count": 1, "content": 500, "unit": "g", "container": None}),
        ("6x1L", {"count": 6, "content": 1, "unit": "l", "container": None}),
    ],
)
def test_reads_a_package_size_in_a_quantity(quantity, pack):
    assert format_in_quantity(quantity) == pack


@pytest.mark.parametrize("quantity", [None, "", "2", "2 ud", "1,5 L extra", "medio kilo"])
def test_a_count_or_text_quantity_is_no_format(quantity):
    assert format_in_quantity(quantity) is None
