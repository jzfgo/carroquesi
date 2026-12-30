import uuid
from datetime import UTC, datetime

from sqlalchemy import JSON, Boolean, Column, Index, String, UniqueConstraint, event, text
from sqlmodel import Field, SQLModel

from app.core.fold import fold_name
from app.db.waitlist_models import WaitlistSignup  # noqa: F401


def _uuid() -> str:
    return str(uuid.uuid4())


def _now() -> datetime:
    return datetime.now(UTC)


class User(SQLModel, table=True):
    __tablename__ = "users"

    id: str = Field(default_factory=_uuid, primary_key=True)
    firebase_uid: str = Field(unique=True, index=True)
    display_name: str | None = None
    email: str = Field(unique=True, index=True)
    photo_url: str | None = None
    created_at: datetime = Field(default_factory=_now)
    receipt_consent: str | None = None
    receipt_consent_at: datetime | None = None
    classify_consent: str | None = None
    classify_consent_at: datetime | None = None
    timezone: str | None = None


class List(SQLModel, table=True):
    __tablename__ = "lists"
    __table_args__ = (Index("ix_lists_owner_id_create_key", "owner_id", "create_key", unique=True),)

    id: str = Field(default_factory=_uuid, primary_key=True)
    name: str
    emoji: str | None = None
    owner_id: str = Field(foreign_key="users.id")
    created_at: datetime = Field(default_factory=_now)
    updated_at: datetime = Field(default_factory=_now)
    create_key: str | None = None
    revision: int = Field(default=0, sa_column_kwargs={"server_default": text("0")})


class ListChange(SQLModel, table=True):
    __tablename__ = "list_changes"
    __table_args__ = (Index("ix_list_changes_list_id_revision", "list_id", "revision"),)

    id: str = Field(default_factory=_uuid, primary_key=True)
    list_id: str = Field(foreign_key="lists.id", ondelete="CASCADE")
    revision: int
    kind: str
    entity_id: str


class ListMember(SQLModel, table=True):
    __tablename__ = "list_members"
    __table_args__ = (
        Index(
            "uq_list_members_default_per_user",
            "user_id",
            unique=True,
            sqlite_where=text("is_default"),
            postgresql_where=text("is_default"),
        ),
    )

    id: str = Field(default_factory=_uuid, primary_key=True)
    list_id: str = Field(foreign_key="lists.id")
    user_id: str = Field(foreign_key="users.id")
    created_at: datetime = Field(default_factory=_now)
    is_default: bool = Field(
        default=False, sa_column=Column(Boolean, nullable=False, server_default=text("0"))
    )
    last_seen_at: datetime | None = Field(default=None)


def pack_columns(pack: dict | None) -> dict:
    return {
        "pack_count": pack["count"] if pack else None,
        "pack_content": pack["content"] if pack else None,
        "pack_content_unit": pack["unit"] if pack else None,
        "pack_container": pack.get("container") if pack else None,
        "pack_source": "manual" if pack else None,
        "pack_container_source": "manual" if pack and pack.get("container") else None,
    }


class ListItem(SQLModel, table=True):
    __tablename__ = "list_items"
    __table_args__ = (
        Index(
            "ix_list_items_list_id_name_folded",
            "list_id",
            "name_folded",
            postgresql_ops={"name_folded": "varchar_pattern_ops"},
        ),
    )

    id: str = Field(default_factory=_uuid, primary_key=True)
    list_id: str = Field(foreign_key="lists.id")
    name: str
    name_folded: str = Field(
        default="", sa_column=Column(String, nullable=False, server_default=text("''"))
    )
    quantity: str | None = None
    purchased_quantity: str | None = None
    brand: str | None = None
    stores: list[str] = Field(
        default_factory=list, sa_column=Column(JSON, server_default=text("'[]'"))
    )
    purchased_at: datetime | None = Field(default=None)
    purchased_by: str | None = Field(default=None, foreign_key="users.id")
    added_by: str = Field(foreign_key="users.id")
    created_at: datetime = Field(default_factory=_now)
    updated_at: datetime = Field(default_factory=_now)
    ean: str | None = Field(default=None)
    price: float | None = Field(default=None)
    price_per: str | None = Field(default=None)
    price_store: str | None = Field(default=None)
    price_reduced: bool = Field(
        default=False, sa_column=Column(Boolean, nullable=False, server_default=text("0"))
    )
    price_before: float | None = Field(default=None)
    pack_count: int | None = Field(default=None)
    pack_content: float | None = Field(default=None)
    pack_content_unit: str | None = Field(default=None)
    pack_container: str | None = Field(default=None)
    pack_source: str | None = Field(default=None)
    pack_container_source: str | None = Field(default=None)
    name_as_entered: str | None = Field(default=None)
    pack_from_name_disabled: bool = Field(
        default=False, sa_column=Column(Boolean, nullable=False, server_default=text("0"))
    )
    purchase_id: str | None = Field(default=None, foreign_key="purchases.id", index=True)

    @property
    def pack(self) -> dict | None:
        if (
            self.pack_content is None
            and (self.pack_count or 1) == 1
            and self.pack_container is None
        ):
            return None
        return {
            "count": self.pack_count or 1,
            "content": self.pack_content,
            "unit": self.pack_content_unit,
            "container": self.pack_container,
        }

    def change_pack(self, pack: dict | None) -> None:
        if pack == self.pack:
            return
        container, container_source = self.pack_container, self.pack_container_source
        for column, value in pack_columns(pack).items():
            setattr(self, column, value)
        if container_source and container and self.pack_container == container:
            self.pack_container_source = container_source
        self.ean = None


@event.listens_for(ListItem, "before_insert")
@event.listens_for(ListItem, "before_update")
def _sync_list_item_name_folded(_mapper: object, _connection: object, target: ListItem) -> None:
    target.name_folded = fold_name(target.name)


class Purchase(SQLModel, table=True):
    __tablename__ = "purchases"
    __table_args__ = (
        Index(
            "uq_purchases_open_per_list",
            "list_id",
            "tears_off_at",
            unique=True,
            sqlite_where=text("closed_at IS NULL"),
            postgresql_where=text("closed_at IS NULL"),
        ),
    )

    id: str = Field(default_factory=_uuid, primary_key=True)
    list_id: str = Field(foreign_key="lists.id", index=True)
    opened_at: datetime = Field(default_factory=_now)
    tears_off_at: datetime
    closed_at: datetime | None = Field(default=None)
    store: str | None = None
    total: float | None = Field(default=None)


class ListStore(SQLModel, table=True):
    __tablename__ = "list_stores"
    __table_args__ = (UniqueConstraint("list_id", "store_key"),)

    id: str = Field(default_factory=_uuid, primary_key=True)
    list_id: str = Field(foreign_key="lists.id")
    store_key: str
    display_name: str
    created_at: datetime = Field(default_factory=_now)
    updated_at: datetime = Field(default_factory=_now)


class ListInvite(SQLModel, table=True):
    __tablename__ = "list_invites"

    id: str = Field(default_factory=_uuid, primary_key=True)
    list_id: str = Field(foreign_key="lists.id")
    invited_email: str | None = None
    invited_by: str = Field(foreign_key="users.id")
    created_at: datetime = Field(default_factory=_now)


class BarcodeCache(SQLModel, table=True):
    __tablename__ = "barcode_cache"

    id: str = Field(default_factory=_uuid, primary_key=True)
    ean: str = Field(unique=True, index=True)
    name: str
    brand: str | None = None
    stores: str | None = None
    quantity: str | None = None
    categories_tags: list[str] | None = Field(
        default=None, sa_column=Column(JSON(none_as_null=True))
    )
    category: str | None = None
    created_at: datetime = Field(default_factory=_now)


class Category(SQLModel, table=True):
    __tablename__ = "categories"

    id: str = Field(primary_key=True)
    name_es: str
    taxonomy: str


class ListProduct(SQLModel, table=True):
    __tablename__ = "list_products"
    __table_args__ = (UniqueConstraint("list_id", "name_folded", "brand_folded"),)

    id: str = Field(default_factory=_uuid, primary_key=True)
    list_id: str = Field(foreign_key="lists.id")
    name_folded: str
    brand_folded: str
    category: str
    category_source: str
    created_at: datetime = Field(default_factory=_now)
    updated_at: datetime = Field(default_factory=_now)


class ReceiptScan(SQLModel, table=True):
    __tablename__ = "receipt_scans"

    id: str = Field(default_factory=_uuid, primary_key=True)
    list_id: str = Field(foreign_key="lists.id")
    scanned_by: str = Field(foreign_key="users.id")
    store: str | None = None
    receipt_at: datetime | None = None
    receipt_total: float | None = None
    parsed_lines: list[dict] | None = Field(default=None, sa_column=Column(JSON))
    match_result: list[dict] | None = Field(default=None, sa_column=Column(JSON))
    inference_source: str | None = None
    items_updated: int = 0
    created_at: datetime = Field(default_factory=_now)
    applied_at: datetime | None = None
    purchase_id: str | None = Field(default=None, foreign_key="purchases.id", index=True)
    file_path: str | None = None
    file_content_type: str | None = None
    file_pages: int | None = None


class ReceiptNameMapping(SQLModel, table=True):
    __tablename__ = "receipt_name_mappings"
    __table_args__ = (UniqueConstraint("store", "receipt_name", "confirmed_by"),)

    id: str = Field(default_factory=_uuid, primary_key=True)
    store: str
    receipt_name: str
    item_name: str
    item_brand: str | None = None
    confirmed_by: str = Field(foreign_key="users.id")
    use_count: int = 1
    created_at: datetime = Field(default_factory=_now)
    updated_at: datetime = Field(default_factory=_now)


class ChainArticleMapping(SQLModel, table=True):
    __tablename__ = "chain_article_mappings"
    __table_args__ = (UniqueConstraint("list_id", "chain", "article"),)

    id: str = Field(default_factory=_uuid, primary_key=True)
    list_id: str = Field(foreign_key="lists.id")
    chain: str
    article: str
    item_name: str
    item_brand: str | None = None
    confirmed_by: str = Field(foreign_key="users.id")
    use_count: int = 1
    created_at: datetime = Field(default_factory=_now)
    updated_at: datetime = Field(default_factory=_now)


class FeedbackSubmission(SQLModel, table=True):
    __tablename__ = "feedback_submissions"

    id: str = Field(default_factory=_uuid, primary_key=True)
    user_id: str = Field(foreign_key="users.id")
    message: str
    email: str | None = None
    source: str = Field(default="manual")
    user_agent: str | None = None
    created_at: datetime = Field(default_factory=_now)


class UserFeature(SQLModel, table=True):
    __tablename__ = "user_features"
    __table_args__ = (UniqueConstraint("user_id", "feature"),)

    id: str = Field(default_factory=_uuid, primary_key=True)
    user_id: str = Field(foreign_key="users.id", index=True)
    feature: str
    enabled: bool = True
    granted_by: str
    created_at: datetime = Field(default_factory=_now)
    updated_at: datetime = Field(default_factory=_now)


class PushToken(SQLModel, table=True):
    __tablename__ = "push_tokens"

    id: str = Field(default_factory=_uuid, primary_key=True)
    user_id: str = Field(foreign_key="users.id", index=True)
    token: str = Field(unique=True, index=True)
    created_at: datetime = Field(default_factory=_now)
    last_registered_at: datetime = Field(default_factory=_now)


class ReportRun(SQLModel, table=True):
    __tablename__ = "report_runs"
    __table_args__ = (UniqueConstraint("list_id", "period"),)

    id: str = Field(default_factory=_uuid, primary_key=True)
    list_id: str = Field(foreign_key="lists.id")
    period: str
    timezone: str
    status: str
    error: str | None = None
    attempts: int = 1
    started_at: datetime = Field(default_factory=_now)
    finished_at: datetime | None = None


class ListArchive(SQLModel, table=True):
    __tablename__ = "list_archives"
    __table_args__ = (UniqueConstraint("user_id", "list_id"),)

    id: str = Field(default_factory=_uuid, primary_key=True)
    user_id: str = Field(foreign_key="users.id")
    list_id: str = Field(foreign_key="lists.id")
    archived_at: datetime = Field(default_factory=_now)


class ReportOptOut(SQLModel, table=True):
    __tablename__ = "report_opt_outs"
    __table_args__ = (UniqueConstraint("user_id", "list_id"),)

    id: str = Field(default_factory=_uuid, primary_key=True)
    user_id: str = Field(foreign_key="users.id")
    list_id: str = Field(foreign_key="lists.id")
    created_at: datetime = Field(default_factory=_now)
