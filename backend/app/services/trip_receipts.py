from collections.abc import Collection

from sqlmodel import Session, col, select

from app.db.models import ReceiptScan
from app.schemas.purchases import PurchaseReceipt


def scanned_trips(session: Session, trip_ids: Collection[str]) -> set[str]:
    linked = session.exec(
        select(ReceiptScan.purchase_id).where(col(ReceiptScan.purchase_id).in_(trip_ids)).distinct()
    ).all()
    return {trip_id for trip_id in linked if trip_id is not None}


def stored_receipts(session: Session, trip_ids: Collection[str]) -> dict[str, PurchaseReceipt]:
    stored = session.exec(
        select(
            ReceiptScan.purchase_id,
            ReceiptScan.id,
            ReceiptScan.file_content_type,
            ReceiptScan.file_pages,
        )
        .where(
            col(ReceiptScan.purchase_id).in_(trip_ids),
            col(ReceiptScan.file_path).is_not(None),
        )
        .order_by(col(ReceiptScan.created_at).asc(), col(ReceiptScan.id).asc())
    ).all()
    return {
        trip_id: PurchaseReceipt(scan_id=scan_id, content_type=content_type, pages=pages)
        for trip_id, scan_id, content_type, pages in stored
        if trip_id is not None
    }
