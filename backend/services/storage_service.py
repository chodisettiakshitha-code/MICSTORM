import hashlib
import logging
import secrets
import time

import requests
from bson import Binary
from pymongo.database import Database

from backend.config.settings import get_env
from backend.models.collections import utc_now
from backend.utils.validation import (
    ALLOWED_IMAGE_MIME,
    MAX_SCREENSHOT_BYTES,
    validate_image_magic_bytes,
)

logger = logging.getLogger("micstorm.storage")


class StorageError(Exception):
    def __init__(self, message: str, status_code: int = 400, code: str = "INVALID_SCREENSHOT"):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code


def _ext_for_mime(mime_type: str) -> str:
    if mime_type == "image/png":
        return "png"
    if mime_type == "image/webp":
        return "webp"
    return "jpg"


def normalize_image_mime(mime_type: str, data: bytes | None = None) -> str:
    """Normalize browser MIME quirks (e.g. image/jpg) and sniff magic bytes when generic."""
    mt = (mime_type or "").split(";")[0].strip().lower()
    if mt == "image/jpg":
        return "image/jpeg"
    if mt == "image/x-png":
        return "image/png"
    if mt in ALLOWED_IMAGE_MIME:
        return mt
    if data and len(data) >= 12:
        if data[:4] == b"\x89PNG":
            return "image/png"
        if data[:3] == b"\xff\xd8\xff":
            return "image/jpeg"
        if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
            return "image/webp"
    return mt


def validate_screenshot_bytes(data: bytes | None, mime_type: str, original_name: str = "") -> tuple[bool, str]:
    if not data:
        return False, "Payment screenshot upload is required."
    norm_mime = normalize_image_mime(mime_type, data)
    if norm_mime not in ALLOWED_IMAGE_MIME:
        return False, "Invalid file type. Only PNG, JPG/JPEG, and WebP screenshots are allowed."
    if len(data) > MAX_SCREENSHOT_BYTES:
        mb = MAX_SCREENSHOT_BYTES // (1024 * 1024)
        return False, f"Payment screenshot exceeds maximum size of {mb} MB."
    if not validate_image_magic_bytes(data, norm_mime):
        return False, "Uploaded file content does not match a valid PNG, JPEG, or WebP image."
    return True, ""


def _upload_vercel_blob(data: bytes, pathname: str, mime_type: str, token: str) -> dict:
    url = f"https://blob.vercel-storage.com/{pathname}"
    resp = requests.put(
        url,
        data=data,
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": mime_type,
            "x-content-type": mime_type,
            "x-add-random-suffix": "0",
        },
        timeout=20,
    )
    if not resp.ok:
        raise RuntimeError(f"Vercel Blob upload failed ({resp.status_code}): {resp.text[:200]}")
    payload = resp.json()
    return {
        "storageProvider": "vercel_blob",
        "url": payload.get("url", ""),
        "publicId": payload.get("pathname", pathname),
    }


def _upload_cloudinary(data: bytes, mime_type: str, original_name: str, env: dict) -> dict:
    folder = "micstorm-2027/payments"
    timestamp = int(time.time())
    public_id = f"pay-{secrets.token_hex(10)}"
    sign_str = f"folder={folder}&public_id={public_id}&timestamp={timestamp}{env['cloudinary_api_secret']}"
    signature = hashlib.sha1(sign_str.encode("utf-8")).hexdigest()

    endpoint = f"https://api.cloudinary.com/v1_1/{env['cloudinary_cloud_name']}/image/upload"
    resp = requests.post(
        endpoint,
        data={
            "api_key": env["cloudinary_api_key"],
            "timestamp": str(timestamp),
            "folder": folder,
            "public_id": public_id,
            "signature": signature,
        },
        files={"file": (f"{public_id}.{_ext_for_mime(mime_type)}", data, mime_type)},
        timeout=25,
    )
    if not resp.ok:
        raise RuntimeError(f"Cloudinary upload failed ({resp.status_code}): {resp.text[:200]}")
    payload = resp.json()
    return {
        "storageProvider": "cloudinary",
        "url": payload.get("secure_url", ""),
        "publicId": payload.get("public_id", public_id),
    }


def _store_in_mongodb(
    db: Database,
    data: bytes,
    mime_type: str,
    safe_name: str,
    registration_id: str,
    transaction_id: str,
) -> dict:
    now = utc_now()
    doc = db["payment_screenshots"].insert_one(
        {
            "transactionId": transaction_id.upper(),
            "registrationId": registration_id,
            "mimeType": mime_type,
            "sizeBytes": len(data),
            "originalName": safe_name,
            "data": Binary(data),
            "createdAt": now,
            "updatedAt": now,
        }
    )
    doc_id = doc.inserted_id
    return {
        "storageProvider": "mongodb",
        "url": f"/api/admin/screenshots/{doc_id}",
        "publicId": str(doc_id),
        "mimeType": mime_type,
        "sizeBytes": len(data),
        "originalName": safe_name,
        "screenshotDocId": doc_id,
    }


def store_payment_screenshot(
    db: Database,
    data: bytes,
    mime_type: str,
    original_name: str,
    registration_id: str,
    transaction_id: str,
) -> dict:
    """
    Persist validated payment screenshot (NEVER writes to local filesystem).
    Priority:
      1. Vercel Blob (BLOB_READ_WRITE_TOKEN)
      2. Cloudinary (CLOUDINARY_*)
      3. MongoDB payment_screenshots collection (served strictly behind admin auth)
    If an external cloud upload fails and MongoDB fallback is enabled, falls back
    gracefully so registration submission does NOT fail with HTTP 500.
    """
    norm_mime = normalize_image_mime(mime_type, data)
    ok, msg = validate_screenshot_bytes(data, norm_mime, original_name)
    if not ok:
        raise StorageError(msg, status_code=400, code="INVALID_SCREENSHOT")

    env = get_env()
    ext = _ext_for_mime(norm_mime)
    safe_name = (original_name or "payment-proof")[:120]
    pathname = f"micstorm-2027/payments/{registration_id}-{secrets.token_hex(6)}.{ext}"
    cloud_errors: list[str] = []

    # 1. Vercel Blob
    if env["blob_token"]:
        try:
            res = _upload_vercel_blob(data, pathname, norm_mime, env["blob_token"])
            return {
                **res,
                "mimeType": norm_mime,
                "sizeBytes": len(data),
                "originalName": safe_name,
                "screenshotDocId": None,
            }
        except Exception as blob_err:
            logger.error("Vercel Blob screenshot upload failed: %s", blob_err)
            cloud_errors.append(f"Vercel Blob: {blob_err}")

    # 2. Cloudinary
    if (
        env["cloudinary_cloud_name"]
        and env["cloudinary_api_key"]
        and env["cloudinary_api_secret"]
    ):
        try:
            res = _upload_cloudinary(data, norm_mime, safe_name, env)
            return {
                **res,
                "mimeType": norm_mime,
                "sizeBytes": len(data),
                "originalName": safe_name,
                "screenshotDocId": None,
            }
        except Exception as cld_err:
            logger.error("Cloudinary screenshot upload failed: %s", cld_err)
            cloud_errors.append(f"Cloudinary: {cld_err}")

    # 3. Persistent MongoDB binary storage (never local filesystem; admin-auth gated)
    if env["allow_mongo_screenshot_fallback"]:
        if cloud_errors:
            logger.warning(
                "Falling back to MongoDB screenshot storage for %s after cloud error(s): %s",
                registration_id,
                "; ".join(cloud_errors),
            )
        return _store_in_mongodb(db, data, norm_mime, safe_name, registration_id, transaction_id)

    if cloud_errors:
        raise StorageError(
            "Unable to upload payment screenshot to cloud storage. Please try again or contact the organizers.",
            status_code=502,
            code="STORAGE_UPLOAD_FAILED",
        )

    raise StorageError(
        "Persistent screenshot cloud storage is not configured. Configure Vercel Blob, Cloudinary, or enable ALLOW_MONGODB_SCREENSHOT_FALLBACK=true.",
        status_code=503,
        code="STORAGE_NOT_CONFIGURED",
    )
