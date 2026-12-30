import logging
import time
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, col, select

from app.db.models import BarcodeCache, Category, ListItem, ListProduct, User
from app.db.models import List as ListModel
from app.schemas.categories import CategoryRead
from app.services.ai import BadAnswer, Refused, Unavailable
from app.services.classifier import TIMEOUT_MS, Classifier, Product
from app.services.feature_flags import is_enabled
from app.services.fold import fold_name, product_key

logger = logging.getLogger(__name__)

TYPED = "typed"
OPENFOODFACTS = "openfoodfacts"
AI = "ai"
FLAG = "ai_product_classification"
BATCH_SIZE = 100
RETRIES = 2
SPLITS = 16
RUN_SECONDS = 280
CALL_SECONDS = TIMEOUT_MS / 1000


def vocabulary(session: Session) -> set[str]:
    return set(session.exec(select(Category.id)).all())


def category_from_tags(tags: list[str] | None, known: set[str]) -> str | None:
    for tag in reversed(tags or []):
        if tag in known:
            return tag
    return None


def _row(session: Session, list_id: str, key: tuple[str, str]) -> ListProduct | None:
    return session.exec(
        select(ListProduct).where(
            ListProduct.list_id == list_id,
            ListProduct.name_folded == key[0],
            ListProduct.brand_folded == key[1],
        )
    ).first()


def category_products(
    session: Session, list_id: str, key: tuple[str, str]
) -> tuple[CategoryRead | None, set[tuple[str, str]]]:
    row = _row(session, list_id, key)
    category = session.get(Category, row.category) if row else None
    if category is None:
        return None, {key}
    products = session.exec(
        select(col(ListProduct.name_folded), col(ListProduct.brand_folded)).where(
            ListProduct.list_id == list_id, ListProduct.category == category.id
        )
    ).all()
    return CategoryRead(id=category.id, name=category.name_es), {
        (name, brand) for name, brand in products
    }


def _set(row: ListProduct, category: str, source: str) -> bool:
    if (row.category, row.category_source) == (category, source):
        return False
    row.category = category
    row.category_source = source
    row.updated_at = datetime.now(UTC)
    return True


def _lock_list(session: Session, list_id: str) -> None:
    session.exec(
        select(ListModel.id).where(ListModel.id == list_id).with_for_update(key_share=True)
    )


def _write(
    session: Session,
    list_id: str,
    key: tuple[str, str],
    category: str,
    source: str,
    keeps: set[str],
    known: set[str],
) -> bool:
    _lock_list(session, list_id)
    row = _row(session, list_id, key)
    if row is None:
        row = ListProduct(
            list_id=list_id,
            name_folded=key[0],
            brand_folded=key[1],
            category=category,
            category_source=source,
        )
        try:
            with session.begin_nested():
                session.add(row)
                session.flush()
            return True
        except IntegrityError:
            row = _row(session, list_id, key)
            assert row is not None
    if row.category in known and row.category_source in keeps:
        return False
    session.add(row)
    return _set(row, category, source)


def _openfoodfacts_category(session: Session, ean: str, known: set[str]) -> str | None:
    tags = session.exec(select(BarcodeCache.categories_tags).where(BarcodeCache.ean == ean)).first()
    return category_from_tags(tags, known)


def place_from_ean(session: Session, item: ListItem) -> None:
    known = vocabulary(session)
    brand = fold_name(item.brand or "")
    lines = session.exec(
        select(ListItem)
        .where(
            ListItem.list_id == item.list_id,
            ListItem.name_folded == fold_name(item.name),
            col(ListItem.ean).is_not(None),
        )
        .order_by(col(ListItem.created_at).desc(), col(ListItem.id).desc())
    ).all()
    for line in lines:
        if line.ean is None or fold_name(line.brand or "") != brand:
            continue
        if (category := _openfoodfacts_category(session, line.ean, known)) is not None:
            key = product_key(item.name, item.brand)
            _write(session, item.list_id, key, category, OPENFOODFACTS, {TYPED}, known)
            return


def copy_on_rename(
    session: Session, list_id: str, old: tuple[str, str], new: tuple[str, str]
) -> None:
    if old == new:
        return
    known = vocabulary(session)
    source = _row(session, list_id, old)
    if source is None or source.category not in known:
        return
    everything = {TYPED, OPENFOODFACTS, AI}
    _write(session, list_id, new, source.category, source.category_source, everything, known)


def place_typed(session: Session, list_id: str, key: tuple[str, str], category: str) -> None:
    _write(session, list_id, key, category, TYPED, set(), vocabulary(session))


@dataclass(frozen=True)
class FillSummary:
    placed: int


def fill_from_openfoodfacts(session: Session) -> FillSummary:
    known = vocabulary(session)
    rows = session.exec(
        select(
            col(ListItem.list_id),
            col(ListItem.name),
            col(ListItem.brand),
            col(BarcodeCache.categories_tags),
        )
        .join(BarcodeCache, col(BarcodeCache.ean) == col(ListItem.ean))
        .order_by(col(ListItem.created_at).desc(), col(ListItem.id).desc())
    ).all()
    latest: dict[tuple[str, tuple[str, str]], str] = {}
    for list_id, name, brand, tags in rows:
        product = (list_id, product_key(name, brand))
        if product in latest:
            continue
        if (category := category_from_tags(tags, known)) is not None:
            latest[product] = category
    stored = {
        (row.list_id, (row.name_folded, row.brand_folded)): row
        for row in session.exec(select(ListProduct)).all()
    }
    placed = 0
    for (list_id, key), category in latest.items():
        row = stored.get((list_id, key))
        if row is not None and (
            (row.category, row.category_source) == (category, OPENFOODFACTS)
            or (row.category_source == TYPED and row.category in known)
        ):
            continue
        placed += _write(session, list_id, key, category, OPENFOODFACTS, {TYPED}, known)
    session.commit()
    return FillSummary(placed=placed)


class _Unplaced:
    pass


UNPLACED = _Unplaced()
type Answer = str | None | _Unplaced


def _sleep(seconds: float) -> None:
    time.sleep(seconds)


def _now() -> float:
    return time.monotonic()


def run_deadline() -> float:
    return _now() + RUN_SECONDS


class OutOfTime(Unavailable):
    reason = "out_of_time"


@dataclass
class _Batch:
    classifier: Classifier
    vocabulary: Sequence[tuple[str, str]]
    deadline: float
    reasons: set[str]
    splits: int = SPLITS


def _call(batch: _Batch, products: Sequence[Product], pause: float) -> list[str | None]:
    if _now() + pause + CALL_SECONDS > batch.deadline:
        raise OutOfTime
    if pause:
        _sleep(pause)
    return batch.classifier.classify(products, batch.vocabulary)


def _ask(batch: _Batch, products: Sequence[Product]) -> list[str | None]:
    attempt = 0
    failed: str | None = None
    while True:
        try:
            return _call(batch, products, 2**attempt if attempt else 0)
        except Unavailable as error:
            if isinstance(error, OutOfTime) or attempt == RETRIES:
                if failed:
                    batch.reasons.add(failed)
                raise
            failed = error.reason
        except BadAnswer as error:
            if attempt == RETRIES:
                raise
            failed = error.reason
        attempt += 1


def _settle(batch: _Batch, products: Sequence[Product]) -> list[Answer]:
    try:
        return list(_ask(batch, products))
    except (BadAnswer, Refused) as error:
        batch.reasons.add(error.reason)
        if len(products) == 1 or batch.splits == 0:
            return [UNPLACED] * len(products)
        batch.splits -= 1
        half = len(products) // 2
        return _settle(batch, products[:half]) + _settle(batch, products[half:])


def _consenting_lists(session: Session) -> list[str]:
    rows = session.exec(
        select(col(ListModel.id), col(ListModel.owner_id))
        .join(User, col(User.id) == col(ListModel.owner_id))
        .where(User.classify_consent == "granted")
        .order_by(col(ListModel.id))
    ).all()
    return [list_id for list_id, owner_id in rows if is_enabled(owner_id, FLAG, session)]


def _candidates(
    session: Session, list_id: str, known: set[str]
) -> list[tuple[tuple[str, str], Product]]:
    placed = {
        (name, brand)
        for name, brand, category in session.exec(
            select(
                col(ListProduct.name_folded),
                col(ListProduct.brand_folded),
                col(ListProduct.category),
            ).where(ListProduct.list_id == list_id)
        ).all()
        if category in known
    }
    lines = session.exec(
        select(col(ListItem.name), col(ListItem.brand))
        .where(ListItem.list_id == list_id)
        .order_by(col(ListItem.created_at).desc(), col(ListItem.id).desc())
    ).all()
    found: dict[tuple[str, str], Product] = {}
    for name, brand in lines:
        key = product_key(name, brand)
        if key not in placed and key not in found:
            found[key] = Product(name=name, brand=brand or None)
    return list(found.items())


def _classify_batch(
    session: Session,
    classifier: Classifier,
    list_id: str,
    batch: list[tuple[tuple[str, str], Product]],
    vocabulary: Sequence[tuple[str, str]],
    known: set[str],
    deadline: float,
) -> int:
    reasons: set[str] = set()
    try:
        answers = _settle(
            _Batch(classifier, vocabulary, deadline, reasons), [product for _, product in batch]
        )
    except Unavailable as error:
        logger.warning(
            "classify list=%s sent=%d placed=0 none=0 failed=%d reason=%s",
            list_id,
            len(batch),
            len(batch),
            ",".join(sorted(reasons | {error.reason})),
        )
        raise
    except Exception:
        logger.error(
            "classify list=%s sent=%d placed=0 none=0 failed=%d reason=error",
            list_id,
            len(batch),
            len(batch),
        )
        raise
    placed = none = failed = 0
    for (key, _), answer in zip(batch, answers, strict=True):
        if isinstance(answer, _Unplaced):
            failed += 1
        elif answer is None:
            none += 1
        else:
            placed += _write(session, list_id, key, answer, AI, {TYPED, OPENFOODFACTS}, known)
    session.commit()
    logger.info(
        "classify list=%s sent=%d placed=%d none=%d failed=%d reason=%s",
        list_id,
        len(batch),
        placed,
        none,
        failed,
        ",".join(sorted(reasons)) or "-",
    )
    return placed


def classify_with_ai(session: Session, classifier: Classifier, *, deadline: float) -> int:
    vocabulary = [
        (id_, name)
        for id_, name in session.exec(
            select(col(Category.id), col(Category.name_es)).order_by(col(Category.id))
        ).all()
    ]
    known = {id_ for id_, _ in vocabulary}
    placed = 0
    for list_id in _consenting_lists(session):
        candidates = _candidates(session, list_id, known)
        for start in range(0, len(candidates), BATCH_SIZE):
            batch = candidates[start : start + BATCH_SIZE]
            try:
                placed += _classify_batch(
                    session, classifier, list_id, batch, vocabulary, known, deadline
                )
            except Unavailable:
                return placed
    return placed
