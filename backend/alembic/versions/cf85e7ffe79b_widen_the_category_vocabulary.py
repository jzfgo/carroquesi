"""widen the category vocabulary

Revision ID: cf85e7ffe79b
Revises: a7c4e91b2d36
Create Date: 2026-12-21 18:00:00.000000

JAV-420: the vocabulary checked against the online sections of five
Spanish chains (Consum, Dia, Carrefour, Alcampo, Mercadona) on
2026-12-21. Adds 142 categories, removes 12 and renames 5: 523 in all.

It also deletes every `ai` guess in `list_products`, so the nightly
classify asks again with the new vocabulary. The downgrade restores the
vocabulary but not those guesses: the next nightly run makes them again.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "cf85e7ffe79b"
down_revision: str | Sequence[str] | None = "a7c4e91b2d36"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ADDED = [
    ("en:paper-napkins", "Servilletas de papel", "products"),
    ("en:sponges-scouring-pads", "Estropajos y esponjas", "products"),
    ("cqs:cleaning-cloths", "Bayetas", "cqs"),
    ("en:cleaning-gloves", "Guantes de limpieza", "products"),
    ("en:mops", "Fregonas", "products"),
    ("en:brooms", "Escobas", "products"),
    ("en:air-fresheners", "Ambientadores", "products"),
    ("en:candles", "Velas", "products"),
    ("en:pest-control", "Insecticidas", "products"),
    ("en:floor-cleaners", "Fregasuelos", "products"),
    ("en:glass-cleaners", "Limpiacristales", "products"),
    ("en:furniture-cleaners-polish", "Limpiamuebles", "products"),
    ("cqs:degreasers", "Quitagrasas", "cqs"),
    ("cqs:hob-cleaners", "Limpiavitrocerámicas", "cqs"),
    ("en:tub-tile-cleaners", "Limpiadores de baño", "products"),
    ("en:toilet-bowl-cleaners", "Limpiadores de WC", "products"),
    ("en:drain-openers", "Desatascadores", "products"),
    ("en:descalers-decalcifiers", "Antical", "products"),
    ("en:ammonia", "Amoniaco", "products"),
    ("en:fabric-stain-removers", "Quitamanchas", "products"),
    ("en:rinse-aids", "Sal y abrillantador para lavavajillas", "products"),
    ("en:parchment-paper", "Papel de horno", "products"),
    ("en:batteries", "Pilas", "products"),
    ("en:disposable-tableware", "Vajilla desechable", "products"),
    ("en:shoe-polishes-waxes", "Cuidado del calzado", "products"),
    ("en:dehumidifiers", "Absorbehumedad", "products"),
    ("en:skin-insect-repellent", "Repelentes de mosquitos", "products"),
    ("en:tampons", "Tampones", "products"),
    ("en:incontinence-aids", "Productos para la incontinencia", "products"),
    ("en:intimate-wash-gels", "Higiene íntima", "beauty"),
    ("en:perfumes", "Colonias y perfumes", "beauty"),
    ("en:hair-dyes", "Tintes para el cabello", "beauty"),
    ("en:hair-styling-products", "Fijadores para el cabello", "products"),
    ("en:hair-masks", "Mascarillas para el cabello", "beauty"),
    ("en:makeup", "Maquillaje", "products"),
    ("en:nail-polishes", "Esmaltes de uñas", "products"),
    ("en:facial-creams", "Cremas faciales", "beauty"),
    ("en:facial-cleansers", "Limpieza facial", "products"),
    ("en:hand-creams", "Cremas de manos", "beauty"),
    ("en:lip-balms", "Bálsamos labiales", "products"),
    ("en:razors-razor-blades", "Maquinillas de afeitar", "products"),
    ("en:depilatories", "Depilación", "products"),
    ("en:dental-floss", "Hilo dental", "products"),
    ("en:denture-cleaners", "Limpieza y fijación de prótesis dentales", "products"),
    ("en:bath-sponges-loofahs", "Esponjas de baño", "products"),
    ("en:cotton-balls", "Algodón", "products"),
    ("en:adhesive-bandages", "Tiritas y vendas", "products"),
    ("en:condoms", "Preservativos", "products"),
    ("cqs:after-sun", "Aftersun", "cqs"),
    ("en:cat-litter", "Arena para gatos", "products"),
    ("en:dry-dog-food", "Pienso para perros", "petfood"),
    ("en:wet-dog-food", "Comida húmeda para perros", "petfood"),
    ("en:dry-cat-food", "Pienso para gatos", "petfood"),
    ("en:wet-cat-food", "Comida húmeda para gatos", "petfood"),
    ("en:dog-treats", "Premios para perros", "products"),
    ("en:cat-treats", "Premios para gatos", "products"),
    ("en:bird-food", "Comida para pájaros", "products"),
    ("en:rodent-food", "Comida para roedores y conejos", "petfood"),
    ("en:fish-food", "Comida para peces", "products"),
    ("fr:petits-pots-pour-bebe", "Potitos", "food"),
    ("cqs:baby-pouches", "Bolsitas de fruta", "cqs"),
    ("en:baby-bottles", "Chupetes y biberones", "products"),
    ("en:flans", "Flanes", "food"),
    ("en:cuajada", "Cuajada", "food"),
    ("cqs:gelatin-desserts", "Gelatinas", "cqs"),
    ("en:dairy-mousses", "Mousses", "food"),
    ("en:condensed-milks", "Leche condensada", "food"),
    ("en:evaporated-milks", "Leche evaporada", "food"),
    ("en:milk-powders", "Leche en polvo", "food"),
    ("en:horchatas-de-chufa", "Horchata", "food"),
    ("en:iced-coffees", "Cafés preparados fríos", "food"),
    ("en:egg-white", "Claras de huevo", "food"),
    ("en:bifidus-yogurts", "Yogures bífidus", "food"),
    ("cqs:protein-yogurts", "Yogures y postres de proteínas", "cqs"),
    ("en:non-dairy-yogurts", "Yogures vegetales", "food"),
    ("en:petits-suisses", "Petit-suisse", "food"),
    ("cqs:young-cheeses", "Queso tierno", "cqs"),
    ("en:gouda", "Gouda", "food"),
    ("en:emmentaler", "Emmental", "food"),
    ("en:spanish-omelettes", "Tortilla de patatas", "food"),
    ("xx:empanadas", "Empanadas y empanadillas", "food"),
    ("cqs:prepared-lasagnas", "Lasañas y canelones preparados", "cqs"),
    ("en:salmorejo", "Salmorejo", "food"),
    ("en:precooked-rices", "Arroz cocido", "food"),
    ("en:mashed-potatoes", "Puré de patatas", "food"),
    ("cqs:soup-noodles", "Fideos", "cqs"),
    ("en:bechamel-sauces", "Bechamel", "food"),
    ("en:bicarbonates-of-soda", "Bicarbonato", "food"),
    ("en:cockles", "Berberechos en conserva", "food"),
    ("cqs:canned-mackerel", "Caballa en conserva", "cqs"),
    ("en:canned-asparagus", "Espárragos en conserva", "food"),
    ("en:canned-artichokes", "Alcachofas en conserva", "food"),
    ("en:canned-peppers", "Pimientos en conserva", "food"),
    ("en:fried-pork-rind", "Cortezas de cerdo", "food"),
    ("en:dietary-supplements", "Complementos alimenticios", "food"),
    ("en:bodybuilding-supplements", "Nutrición deportiva", "food"),
    ("en:textured-soy-protein", "Soja texturizada", "food"),
    ("en:hamburger-buns", "Pan de hamburguesa y perrito", "food"),
    ("en:puff-pastry-sheets", "Masas de hojaldre", "food"),
    ("en:churros", "Churros", "food"),
    ("es:galletas-maria", "Galletas María", "food"),
    ("en:chocolate-biscuits", "Galletas de chocolate", "food"),
    ("en:hot-chocolate-drinks", "Chocolate a la taza", "food"),
    ("en:syrups", "Siropes", "food"),
    ("en:quince-cheeses", "Membrillo", "food"),
    ("en:compotes", "Compotas", "food"),
    ("en:instant-coffee-substitutes", "Cereales solubles y achicoria", "food"),
    ("en:madeleines", "Magdalenas", "food"),
    ("en:brioche-king-cakes", "Roscón de Reyes", "food"),
    ("en:mantecados-and-polvorones", "Polvorones y mantecados", "food"),
    ("en:croutons", "Picatostes", "food"),
    ("en:kombuchas", "Kombucha", "food"),
    ("cqs:gaseosas", "Gaseosa", "cqs"),
    ("cqs:bitter-ginger-ale", "Bitter y ginger ale", "cqs"),
    ("en:flavored-waters", "Agua con sabores", "food"),
    ("en:grape-juices", "Mosto", "food"),
    ("cqs:juices-with-milk", "Zumos con leche", "cqs"),
    ("en:sangria", "Sangría y tinto de verano", "food"),
    ("en:shandy", "Cerveza con limón", "food"),
    ("en:fortified-wines", "Vinos generosos y dulces", "food"),
    ("en:brandys", "Brandy y coñac", "food"),
    ("en:tequilas", "Tequila", "food"),
    ("cqs:anise-liqueurs", "Anís", "cqs"),
    ("en:cocktails", "Cócteles y combinados", "food"),
    ("en:champagnes", "Champán", "food"),
    ("en:offals", "Casquería", "food"),
    ("en:cooked-chicken-breast-slices", "Fiambre de pollo", "food"),
    ("en:breaded-chicken", "Pollo empanado y nuggets", "food"),
    ("en:breaded-fish", "Pescado empanado", "food"),
    ("en:black-pudding", "Morcilla", "food"),
    ("cqs:king-prawns", "Langostinos", "cqs"),
    ("cqs:cured-ham-shoulder", "Paleta curada", "cqs"),
    ("en:ice-pops", "Polos", "food"),
    ("en:frozen-green-peas", "Guisantes congelados", "food"),
    ("en:frozen-spinachs", "Espinacas congeladas", "food"),
    ("en:frozen-mixed-vegetables", "Menestra y ensaladilla congeladas", "food"),
    ("en:dried-lentils", "Lentejas secas", "food"),
    ("en:canned-lentils", "Lentejas cocidas", "food"),
    ("en:dried-chickpeas", "Garbanzos secos", "food"),
    ("en:canned-chickpeas", "Garbanzos cocidos", "food"),
    ("cqs:dried-common-beans", "Alubias secas", "cqs"),
    ("en:canned-common-beans", "Alubias cocidas", "food"),
]

REMOVED = [
    ("en:lentils", "Lentejas", "food"),
    ("en:chickpeas", "Garbanzos", "food"),
    ("en:common-beans", "Alubias", "food"),
    ("en:pulses", "Legumbres secas", "food"),
    ("en:canned-legumes", "Legumbres en conserva", "food"),
    ("en:diet-sodas", "Refrescos light", "food"),
    ("en:mineral-waters", "Aguas minerales", "food"),
    ("en:spring-waters", "Aguas de manantial", "food"),
    ("en:veal-meat", "Carne de ternera", "food"),
    ("en:hams", "Jamón", "food"),
    ("en:cured-hams", "Jamón curado", "food"),
    ("en:drop-cookies", "Cookies", "food"),
]

RENAMED = [
    ("en:beef", "Carne de vaca", "Carne de vacuno"),
    ("en:pizzas", "Pizzas", "Pizzas refrigeradas"),
    (
        "en:fabric-softeners-dryer-sheets",
        "Suavizantes para ropa y toallitas para secadoras",
        "Suavizantes",
    ),
    ("en:cream-soups", "Sopas de tipo crema", "Cremas de verduras"),
    ("en:chocolate-candies", "Dulces de chocolate", "Bombones y chocolatinas"),
]

categories = sa.table(
    "categories",
    sa.column("id", sa.String()),
    sa.column("name_es", sa.String()),
    sa.column("taxonomy", sa.String()),
)
list_products = sa.table("list_products", sa.column("category_source", sa.String()))


def _rows(entries: list[tuple[str, str, str]]) -> list[dict[str, str]]:
    return [{"id": i, "name_es": name, "taxonomy": taxonomy} for i, name, taxonomy in entries]


def _rename(id_: str, name: str) -> None:
    op.execute(categories.update().where(categories.c.id == id_).values(name_es=name))


def upgrade() -> None:
    op.execute(categories.delete().where(categories.c.id.in_([i for i, _, _ in REMOVED])))
    for id_, _, new in RENAMED:
        _rename(id_, new)
    op.bulk_insert(categories, _rows(ADDED))
    op.execute(list_products.delete().where(list_products.c.category_source == "ai"))


def downgrade() -> None:
    op.execute(categories.delete().where(categories.c.id.in_([i for i, _, _ in ADDED])))
    for id_, old, _ in RENAMED:
        _rename(id_, old)
    op.bulk_insert(categories, _rows(REMOVED))
