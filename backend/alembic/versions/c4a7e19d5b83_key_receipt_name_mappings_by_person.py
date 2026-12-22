"""key receipt name mappings by person

Revision ID: c4a7e19d5b83
Revises: b81d6f3a27ce
Create Date: 2026-12-22 10:00:00.000000

"""

from collections.abc import Sequence

from alembic import op

revision: str = "c4a7e19d5b83"
down_revision: str | Sequence[str] | None = "b81d6f3a27ce"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "receipt_name_mappings"
SHARED_KEY = "receipt_name_mappings_store_receipt_name_key"
PERSON_KEY = "receipt_name_mappings_store_receipt_name_confirmed_by_key"
POSTGRES_NAMES = {"uq": "%(table_name)s_%(column_0_N_name)s_key"}


def upgrade() -> None:
    with op.batch_alter_table(TABLE, naming_convention=POSTGRES_NAMES) as batch_op:
        batch_op.drop_constraint(SHARED_KEY, type_="unique")
        batch_op.create_unique_constraint(PERSON_KEY, ["store", "receipt_name", "confirmed_by"])


def downgrade() -> None:
    op.execute(
        """
        DELETE FROM receipt_name_mappings
        WHERE id NOT IN (
            SELECT id FROM (
                SELECT id, ROW_NUMBER() OVER (
                    PARTITION BY store, receipt_name ORDER BY updated_at DESC, id
                ) AS place
                FROM receipt_name_mappings
            ) AS ranked
            WHERE place = 1
        )
        """
    )
    with op.batch_alter_table(TABLE, naming_convention=POSTGRES_NAMES) as batch_op:
        batch_op.drop_constraint(PERSON_KEY, type_="unique")
        batch_op.create_unique_constraint(SHARED_KEY, ["store", "receipt_name"])
