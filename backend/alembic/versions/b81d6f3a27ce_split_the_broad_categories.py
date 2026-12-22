"""split the broad categories

Revision ID: b81d6f3a27ce
Revises: 0c569391b5cf
Create Date: 2026-12-22 19:00:00.000000

JAV-434: splits the categories whose products do not replace each other
(ADR-025). Adds 7 and removes 2: 528 in all.

«Huevos de gallina» becomes «Huevos» on every product, typed ones
included. The `ai` guesses of the split categories are deleted, so the
nightly classify asks again. Any other `typed` category stays as it is.
The downgrade restores the vocabulary, but not those guesses nor which
products were «Huevos de gallina».
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "b81d6f3a27ce"
down_revision: str | Sequence[str] | None = "0c569391b5cf"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ADDED = [
    ("en:all-purpose-cleaners", "Limpiadores multiusos", "products"),
    ("en:wrapping-paper", "Papel de regalo", "products"),
    ("cqs:activity-books", "Libros para colorear y de pegatinas", "cqs"),
    ("en:beef-steaks", "Filetes de vacuno", "food"),
    ("cqs:prime-beef-cuts", "Solomillo, entrecot y chuletón", "cqs"),
    ("en:beef-stew-meat", "Vacuno para guisar", "food"),
    ("cqs:kids-toothbrushes", "Cepillos de dientes infantiles", "cqs"),
]

REMOVED = [
    ("en:household-cleaning-products", "Limpiadores del hogar", "products"),
    ("en:chicken-eggs", "Huevos de gallina", "food"),
]

SPLIT = ["en:stationery", "en:beef", "en:toothbrushes"]

categories = sa.table(
    "categories",
    sa.column("id", sa.String()),
    sa.column("name_es", sa.String()),
    sa.column("taxonomy", sa.String()),
)
list_products = sa.table(
    "list_products",
    sa.column("category", sa.String()),
    sa.column("category_source", sa.String()),
)


def _rows(entries: list[tuple[str, str, str]]) -> list[dict[str, str]]:
    return [{"id": i, "name_es": name, "taxonomy": taxonomy} for i, name, taxonomy in entries]


def _ids(entries: list[tuple[str, str, str]]) -> list[str]:
    return [i for i, _, _ in entries]


def upgrade() -> None:
    op.execute(categories.delete().where(categories.c.id.in_(_ids(REMOVED))))
    op.bulk_insert(categories, _rows(ADDED))
    op.execute(
        list_products.update()
        .where(list_products.c.category == "en:chicken-eggs")
        .values(category="en:eggs")
    )
    op.execute(
        list_products.delete().where(
            list_products.c.category.in_(SPLIT), list_products.c.category_source == "ai"
        )
    )
    op.execute(
        list_products.delete().where(
            list_products.c.category == "en:household-cleaning-products",
            list_products.c.category_source != "typed",
        )
    )


def downgrade() -> None:
    op.execute(categories.delete().where(categories.c.id.in_(_ids(ADDED))))
    op.bulk_insert(categories, _rows(REMOVED))
