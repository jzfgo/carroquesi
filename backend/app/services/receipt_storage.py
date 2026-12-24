from __future__ import annotations

import io
import logging
import threading
from datetime import timedelta
from functools import lru_cache
from pathlib import Path

from google.api_core.exceptions import NotFound, PreconditionFailed
from google.cloud import storage
from google.cloud.storage.retry import DEFAULT_RETRY
from PIL import Image, ImageOps

from app.core.config import get_settings

logger = logging.getLogger(__name__)

DOWNLOAD_URL_EXPIRY = timedelta(minutes=10)
STORE_ATTEMPT_SECONDS = 5
STORE_RETRY_SECONDS = 10

MAX_RECEIPT_BYTES = 10 * 1024 * 1024

_EXTENSIONS = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "application/pdf": "pdf",
}

ALLOWED_CONTENT_TYPES = frozenset(_EXTENSIONS)

THUMB_SIZE = (160, 640)
THUMB_QUALITY = 75

_MAX_DECODE_PIXELS = 40_000_000

_RENDER_SLOTS = threading.BoundedSemaphore(2)

_SOURCE_GENERATION = "source_generation"


@lru_cache
def _get_client() -> storage.Client:
    return storage.Client.from_service_account_json(
        str(Path(get_settings().firebase_credentials_path).expanduser())
    )


def is_configured() -> bool:
    return bool(get_settings().receipt_storage_bucket)


def _bucket() -> storage.Bucket:
    if not is_configured():
        raise RuntimeError("Receipt storage is not configured (RECEIPT_STORAGE_BUCKET is empty)")
    return _get_client().bucket(get_settings().receipt_storage_bucket)


def store_receipt(list_id: str, scan_id: str, content_type: str, data: bytes) -> str | None:
    ext = _EXTENSIONS.get(content_type)
    if ext is None or not is_configured():
        return None
    path = f"receipts/{list_id}/{scan_id}.{ext}"
    try:
        _bucket().blob(path).upload_from_string(
            data,
            content_type=content_type,
            timeout=STORE_ATTEMPT_SECONDS,
            retry=DEFAULT_RETRY.with_timeout(STORE_RETRY_SECONDS),
        )
    except Exception:
        logger.exception("receipt file store failed scan=%s", scan_id)
        return None
    return path


def generate_download_url(path: str) -> str:
    return (
        _bucket()
        .blob(path)
        .generate_signed_url(
            version="v4",
            expiration=DOWNLOAD_URL_EXPIRY,
            method="GET",
        )
    )


def thumbnail_path(list_id: str, scan_id: str) -> str:
    return f"receipts/{list_id}/{scan_id}.thumb.jpg"


def thumbnail_download_url(list_id: str, scan_id: str, file_path: str) -> str | None:
    bucket = _bucket()
    original = bucket.blob(file_path)
    try:
        original.reload()
    except NotFound:
        return None
    source = str(original.generation)
    thumb = bucket.blob(thumbnail_path(list_id, scan_id))
    try:
        thumb.reload()
        fresh = (thumb.metadata or {}).get(_SOURCE_GENERATION) == source
    except NotFound:
        fresh = False
    if not fresh:
        try:
            data = original.download_as_bytes(if_generation_match=original.generation)
        except NotFound, PreconditionFailed:
            return None
        rendered = render_thumbnail(data)
        if rendered is None:
            return None
        thumb.metadata = {_SOURCE_GENERATION: source}
        thumb.upload_from_string(rendered, content_type="image/jpeg")
    return thumb.generate_signed_url(
        version="v4",
        expiration=DOWNLOAD_URL_EXPIRY,
        method="GET",
    )


def render_thumbnail(data: bytes) -> bytes | None:
    try:
        with _RENDER_SLOTS, Image.open(io.BytesIO(data)) as img:
            img.draft("RGB", THUMB_SIZE)
            if img.width * img.height > _MAX_DECODE_PIXELS:
                return None
            upright = ImageOps.exif_transpose(img)
            upright.thumbnail(THUMB_SIZE)
            out = io.BytesIO()
            upright.convert("RGB").save(out, "JPEG", quality=THUMB_QUALITY, optimize=True)
            return out.getvalue()
    except Exception:
        logger.warning("receipt thumbnail render failed", exc_info=True)
        return None


def delete_list_receipts(list_id: str) -> int:
    if not is_configured():
        return 0
    blobs = list(_bucket().list_blobs(prefix=f"receipts/{list_id}/"))
    for blob in blobs:
        blob.delete()
    return len(blobs)
