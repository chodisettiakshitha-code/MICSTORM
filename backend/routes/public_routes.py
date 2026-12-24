import hashlib
import io
import json
import logging
import sys
from flask import Blueprint, jsonify, request, send_file
from pymongo.errors import DuplicateKeyError

from backend.config.database import DatabaseError, get_db, get_db_status
from backend.config.settings import DEFAULT_UPI_INSTRUCTIONS, EVENT_CONSTANTS, get_env
from backend.models.collections import iso_utc, utc_now
from backend.services.email_service import send_registration_emails
from backend.services.payment_service import (
    check_duplicate_transaction_id,
    verify_payment_with_provider,
)
from backend.services.qr_service import create_registration_qr, render_qr_png_bytes
from backend.services.registration_id_service import generate_registration_id
from backend.services.storage_service import (
    StorageError,
    store_payment_screenshot,
    validate_screenshot_bytes,
)
from backend.utils.rate_limit import rate_limit
from backend.utils.security import hash_qr_token
from backend.utils.validation import MAX_SCREENSHOT_BYTES, validate_registration_payload

logger = logging.getLogger("micstorm.public")
public_bp = Blueprint("public", __name__, url_prefix="/api")


def _default_settings(env: dict) -> dict:
    return {
        "upiId": env["default_upi_id"],
        "upiPayeeName": env["default_upi_payee_name"],
        "upiInstructions": DEFAULT_UPI_INSTRUCTIONS,
        "paymentQrDataUrl": "",
        "registrationDeadlineIso": EVENT_CONSTANTS["REGISTRATION_DEADLINE_ISO"],
        "registrationDeadlineLabel": EVENT_CONSTANTS["REGISTRATION_DEADLINE_LABEL"],
        "eventDateLabel": EVENT_CONSTANTS["EVENT_DATE_LABEL"],
        "eventTiming": EVENT_CONSTANTS["EVENT_TIMING"],
        "venue": EVENT_CONSTANTS["VENUE"],
        "organizerNotificationEmail": env["organizer_notification_email"],
        "registrationsOpen": True,
        "paymentProvider": env["payment_verification_provider"],
    }


def _get_effective_settings() -> dict:
    env = get_env()
    try:
        db = get_db()
        doc = db["settings"].find_one({"key": "global"})
        if doc:
            return doc
    except DatabaseError:
        pass
    except Exception as err:
        logger.warning("Falling back to default settings: %s", err)
    return _default_settings(env)


@public_bp.get("/health")
def health():
    env = get_env()
    db_status, db_connected = get_db_status()
    return jsonify(
        {
            "success": True,
            "service": "MIC STORM 2027 API (Python Flask)",
            "runtime": f"Python {sys.version.split()[0]}",
            "environment": "vercel-serverless" if env["is_vercel"] else env["env_name"],
            "database": {
                "configured": bool(env["mongodb_uri"]),
                "status": db_status,
                "connected": db_connected,
            },
            "email": {
                "configured": bool(
                    (env["smtp_host"] and env["smtp_user"] and env["smtp_pass"])
                    or env["resend_api_key"]
                ),
                "provider": env["email_provider"],
            },
            "storage": {
                "vercelBlob": bool(env["blob_token"]),
                "cloudinary": bool(
                    env["cloudinary_cloud_name"]
                    and env["cloudinary_api_key"]
                    and env["cloudinary_api_secret"]
                ),
                "mongoFallback": env["allow_mongo_screenshot_fallback"],
            },
            "timestamp": iso_utc(utc_now()),
        }
    )


@public_bp.get("/config")
def get_config():
    settings = _get_effective_settings()
    payment_configured = bool(settings.get("upiId") or settings.get("paymentQrDataUrl"))
    return jsonify(
        {
            "success": True,
            "event": {
                "name": EVENT_CONSTANTS["EVENT_NAME"],
                "mainTagline": EVENT_CONSTANTS["MAIN_TAGLINE"],
                "secondaryTagline": EVENT_CONSTANTS["SECONDARY_TAGLINE"],
                "college": EVENT_CONSTANTS["COLLEGE"],
                "partner": EVENT_CONSTANTS["PARTNER"],
                "venue": settings.get("venue") or EVENT_CONSTANTS["VENUE"],
                "venueMapUrl": EVENT_CONSTANTS["VENUE_MAP_URL"],
                "registrationDeadlineIso": (
                    settings.get("registrationDeadlineIso")
                    or EVENT_CONSTANTS["REGISTRATION_DEADLINE_ISO"]
                ),
                "registrationDeadlineLabel": (
                    settings.get("registrationDeadlineLabel")
                    or EVENT_CONSTANTS["REGISTRATION_DEADLINE_LABEL"]
                ),
                "eventDateLabel": settings.get("eventDateLabel") or EVENT_CONSTANTS["EVENT_DATE_LABEL"],
                "eventTiming": settings.get("eventTiming") or EVENT_CONSTANTS["EVENT_TIMING"],
                "durationHours": EVENT_CONSTANTS["DURATION_HOURS"],
                "maxTeamSize": EVENT_CONSTANTS["MAX_TEAM_SIZE"],
                "feePerPerson": EVENT_CONSTANTS["FEE_PER_PERSON"],
                "currency": EVENT_CONSTANTS["CURRENCY"],
                "outsidersAllowed": EVENT_CONSTANTS["OUTSIDERS_ALLOWED"],
                "domains": EVENT_CONSTANTS["DOMAINS"],
                "coordinators": EVENT_CONSTANTS["COORDINATORS"],
                "registrationsOpen": settings.get("registrationsOpen", True) is not False,
            },
            "payment": {
                "configured": payment_configured,
                "provider": settings.get("paymentProvider") or "manual_upi",
                "upiId": settings.get("upiId") or "",
                "upiPayeeName": settings.get("upiPayeeName") or EVENT_CONSTANTS["COLLEGE"],
                "upiInstructions": settings.get("upiInstructions") or DEFAULT_UPI_INSTRUCTIONS,
                "paymentQrDataUrl": settings.get("paymentQrDataUrl") or "",
            },
        }
    )


@public_bp.post("/registrations")
@rate_limit(
    "registration",
    max_requests=15,
    window_seconds=900,
    message="Too many registration attempts from this IP. Please wait 15 minutes and try again.",
)
def create_registration():
    db = get_db()
    env = get_env()

    settings = _get_effective_settings()
    if settings.get("registrationsOpen", True) is False:
        return (
            jsonify(
                {
                    "success": False,
                    "code": "REGISTRATIONS_CLOSED",
                    "message": "Registrations for MIC STORM 2027 are currently closed.",
                }
            ),
            403,
        )

    # Support multipart/form-data (`payload` JSON + `screenshot`) OR direct JSON body
    raw_payload = None
    if "payload" in request.form:
        try:
            raw_payload = json.loads(request.form["payload"])
        except (ValueError, TypeError):
            return (
                jsonify({"success": False, "message": "Invalid registration payload format."}),
                400,
            )
    elif request.is_json:
        raw_payload = request.get_json(silent=True)
    else:
        raw_payload = request.form.to_dict() if request.form else None

    # 1. Strict field validation + server-authoritative fee calculation
    ok, validation_result = validate_registration_payload(raw_payload)
    if not ok:
        errors = validation_result
        return (
            jsonify(
                {
                    "success": False,
                    "code": "VALIDATION_ERROR",
                    "message": errors[0]["message"] if errors else "Validation failed.",
                    "errors": errors,
                }
            ),
            400,
        )

    data = validation_result

    # 2. Payment transaction ID format check + optional gateway verification
    payment_check = verify_payment_with_provider(
        transaction_id=data["transactionId"],
        expected_amount=data["registrationFee"],
        currency=data["currency"],
        provider=data.get("paymentProvider") or settings.get("paymentProvider") or "manual_upi",
    )
    if not payment_check["ok"] and payment_check["status"] == "Rejected":
        return (
            jsonify(
                {
                    "success": False,
                    "code": "INVALID_PAYMENT",
                    "message": payment_check.get("reason") or "Payment verification failed.",
                }
            ),
            400,
        )

    # 3. Duplicate transaction ID check before uploading or inserting
    if check_duplicate_transaction_id(db, data["transactionId"]):
        return (
            jsonify(
                {
                    "success": False,
                    "code": "DUPLICATE_TRANSACTION_ID",
                    "message": "This Transaction / Reference ID has already been submitted. Duplicate payment IDs are not permitted.",
                }
            ),
            409,
        )

    # 4. Read & validate payment screenshot (required unless verified directly via gateway API)
    uploaded_file = request.files.get("screenshot")
    file_bytes: bytes | None = None
    file_mime = ""
    file_name = ""
    if uploaded_file and uploaded_file.filename:
        file_bytes = uploaded_file.read(MAX_SCREENSHOT_BYTES + 1)
        if len(file_bytes) > MAX_SCREENSHOT_BYTES:
            return (
                jsonify(
                    {
                        "success": False,
                        "code": "INVALID_SCREENSHOT",
                        "message": "Uploaded screenshot exceeds the 3 MB size limit.",
                    }
                ),
                413,
            )
        file_mime = (uploaded_file.mimetype or "").lower()
        file_name = uploaded_file.filename

    needs_screenshot = payment_check["status"] != "Verified"
    if needs_screenshot or file_bytes is not None:
        valid_shot, shot_err = validate_screenshot_bytes(file_bytes, file_mime, file_name)
        if not valid_shot:
            return (
                jsonify(
                    {
                        "success": False,
                        "code": "INVALID_SCREENSHOT",
                        "message": shot_err,
                    }
                ),
                400,
            )

    # 5. Generate unique registration ID & non-PII QR verification token
    registration_id = generate_registration_id(db)
    origin = request.headers.get("Origin", "").strip()
    if origin and (origin in env["cors_origins"] or origin.endswith(".vercel.app")):
        base_url = origin
    else:
        base_url = env["app_base_url"]

    qr_bundle = create_registration_qr(registration_id, base_url)

    # 6. Persist payment screenshot (cloud storage or MongoDB fallback, never local disk)
    screenshot_meta = {
        "storageProvider": "none",
        "url": "",
        "publicId": "",
        "mimeType": "",
        "sizeBytes": 0,
        "originalName": "",
        "screenshotDocId": None,
    }
    if file_bytes is not None:
        try:
            screenshot_meta = store_payment_screenshot(
                db=db,
                data=file_bytes,
                mime_type=file_mime,
                original_name=file_name,
                registration_id=registration_id,
                transaction_id=data["transactionId"],
            )
        except StorageError as s_err:
            return (
                jsonify({"success": False, "code": s_err.code, "message": s_err.message}),
                s_err.status_code,
            )
        except Exception as store_err:
            logger.exception("Unexpected screenshot storage error for %s: %s", registration_id, store_err)
            return (
                jsonify(
                    {
                        "success": False,
                        "code": "STORAGE_ERROR",
                        "message": "Failed to save payment screenshot. Please try a smaller PNG/JPG image or contact the organizers.",
                    }
                ),
                502,
            )

    reg_status = (
        "Confirmed" if payment_check["status"] == "Verified" else "Pending Payment Verification"
    )
    ip_raw = request.headers.get("X-Forwarded-For", request.remote_addr or "").split(",")[0].strip()
    ip_hash = (
        hashlib.sha256((ip_raw + (env["qr_token_secret"] or "salt")).encode("utf-8")).hexdigest()[:16]
        if ip_raw
        else ""
    )

    now = utc_now()
    reg_doc = {
        "registrationId": registration_id,
        "teamName": data["teamName"],
        "collegeName": data["collegeName"],
        "collegeCategory": data["collegeCategory"],
        "department": data["department"],
        "yearOfStudy": data["yearOfStudy"],
        "domain": data["domain"],
        "teamLeader": data["teamLeader"],
        "hasSecondMember": data["hasSecondMember"],
        "secondMember": data["secondMember"],
        "participantCount": data["participantCount"],
        "registrationFee": data["registrationFee"],
        "currency": data["currency"],
        "transactionId": data["transactionId"],
        "paymentStatus": payment_check["status"],
        "registrationStatus": reg_status,
        "qrTokenHash": qr_bundle["tokenHash"],
        "qrTokenPreview": qr_bundle["token"],
        "qrCodeDataUrl": qr_bundle["qrCodeDataUrl"],
        "emailDeliveryStatus": {
            "organizer": {"status": "Pending", "sentAt": None, "lastError": ""},
            "leader": {"status": "Pending", "sentAt": None, "lastError": ""},
        },
        "sourceIpHash": ip_hash,
        "notes": "",
        "createdAt": now,
        "updatedAt": now,
    }

    inserted_id = None
    try:
        res = db["registrations"].insert_one(reg_doc)
        inserted_id = res.inserted_id
        reg_doc["_id"] = inserted_id

        db["payment_records"].insert_one(
            {
                "registration": inserted_id,
                "registrationId": registration_id,
                "transactionId": data["transactionId"],
                "provider": payment_check["provider"],
                "expectedAmount": data["registrationFee"],
                "verifiedAmount": payment_check["verifiedAmount"],
                "currency": data["currency"],
                "status": payment_check["status"],
                "verificationMethod": payment_check["verificationMethod"],
                "providerResponseSummary": payment_check["summary"],
                "screenshot": screenshot_meta,
                "reviewedBy": None,
                "reviewedByEmail": "",
                "reviewedAt": None,
                "rejectionReason": "",
                "createdAt": now,
                "updatedAt": now,
            }
        )
    except DuplicateKeyError as dup_err:
        if inserted_id is not None:
            db["registrations"].delete_one({"_id": inserted_id})
        if screenshot_meta.get("screenshotDocId"):
            db["payment_screenshots"].delete_one({"_id": screenshot_meta["screenshotDocId"]})
        if "transactionId" in str(dup_err):
            return (
                jsonify(
                    {
                        "success": False,
                        "code": "DUPLICATE_TRANSACTION_ID",
                        "message": "This Transaction / Reference ID has already been used for another registration.",
                    }
                ),
                409,
            )
        return (
            jsonify(
                {
                    "success": False,
                    "code": "DUPLICATE_RECORD",
                    "message": "A duplicate registration record was detected.",
                }
            ),
            409,
        )
    except Exception as db_write_err:
        # Clean up partial records so user can safely retry without hitting duplicate keys
        if inserted_id is not None:
            try:
                db["registrations"].delete_one({"_id": inserted_id})
            except Exception:
                pass
        if screenshot_meta.get("screenshotDocId"):
            try:
                db["payment_screenshots"].delete_one({"_id": screenshot_meta["screenshotDocId"]})
            except Exception:
                pass
        logger.exception("Database write failed for %s: %s", registration_id, db_write_err)
        return (
            jsonify(
                {
                    "success": False,
                    "code": "DB_WRITE_FAILED",
                    "message": "Unable to save your registration and payment details to the database. Please try again in a moment.",
                }
            ),
            503,
        )

    # 7. Trigger organizer + leader emails AFTER DB save (never loses registration or crashes on email failure)
    try:
        email_results = send_registration_emails(
            db=db,
            registration=reg_doc,
            verify_url=qr_bundle["verifyUrl"],
            organizer_email_override=settings.get("organizerNotificationEmail")
            or env["organizer_notification_email"],
        )
    except Exception as email_err:
        logger.exception("Post-save email dispatch failed for %s: %s", registration_id, email_err)
        email_results = {
            "organizer": {"status": "Failed", "error": str(email_err)[:300]},
            "leader": {"status": "Failed", "error": str(email_err)[:300]},
        }

    txn = reg_doc["transactionId"]
    masked_txn = f"{'*' * max(0, len(txn) - 4)}{txn[-4:]}" if len(txn) > 4 else "****"

    return (
        jsonify(
            {
                "success": True,
                "message": (
                    "Registration confirmed and payment verified!"
                    if payment_check["status"] == "Verified"
                    else "Registration saved! Your payment is queued for verification."
                ),
                "registration": {
                    "registrationId": reg_doc["registrationId"],
                    "teamName": reg_doc["teamName"],
                    "collegeName": reg_doc["collegeName"],
                    "collegeCategory": reg_doc["collegeCategory"],
                    "department": reg_doc["department"],
                    "yearOfStudy": reg_doc["yearOfStudy"],
                    "domain": reg_doc["domain"],
                    "teamLeaderName": reg_doc["teamLeader"]["fullName"],
                    "secondMemberName": (
                        reg_doc["secondMember"]["fullName"] if reg_doc["secondMember"] else None
                    ),
                    "hasSecondMember": reg_doc["hasSecondMember"],
                    "participantCount": reg_doc["participantCount"],
                    "registrationFee": reg_doc["registrationFee"],
                    "currency": reg_doc["currency"],
                    "transactionIdMasked": masked_txn,
                    "paymentStatus": reg_doc["paymentStatus"],
                    "registrationStatus": reg_doc["registrationStatus"],
                    "qrCodeDataUrl": qr_bundle["qrCodeDataUrl"],
                    "verifyToken": qr_bundle["token"],
                    "verifyUrl": qr_bundle["verifyUrl"],
                    "createdAt": iso_utc(reg_doc["createdAt"]),
                    "emailNotifications": {
                        "organizer": email_results["organizer"]["status"],
                        "leader": email_results["leader"]["status"],
                    },
                },
            }
        ),
        201,
    )


@public_bp.get("/verify/<token>")
@rate_limit(
    "verify",
    max_requests=100,
    window_seconds=300,
    message="Verification rate limit exceeded. Please try again shortly.",
)
def verify_qr(token: str):
    clean = (token or "").strip()
    if len(clean) < 24 or len(clean) > 128:
        return jsonify({"success": False, "message": "Invalid verification token format."}), 400

    db = get_db()
    reg = db["registrations"].find_one(
        {"qrTokenHash": hash_qr_token(clean)},
        {
            "registrationId": 1,
            "teamName": 1,
            "teamLeader.fullName": 1,
            "secondMember.fullName": 1,
            "hasSecondMember": 1,
            "domain": 1,
            "participantCount": 1,
            "registrationStatus": 1,
            "paymentStatus": 1,
            "createdAt": 1,
        },
    )
    if not reg:
        return (
            jsonify(
                {
                    "success": False,
                    "message": "No registration found matching this QR verification token.",
                }
            ),
            404,
        )

    attendance = db["attendance"].find_one({"registration": reg["_id"]}, {"checkedInAt": 1})

    # Public endpoint NEVER exposes email, mobile, collegeId, transactionId, or screenshot!
    return jsonify(
        {
            "success": True,
            "verification": {
                "valid": True,
                "registrationId": reg["registrationId"],
                "teamName": reg["teamName"],
                "teamLeaderName": (reg.get("teamLeader") or {}).get("fullName", ""),
                "secondMemberName": (
                    (reg.get("secondMember") or {}).get("fullName")
                    if reg.get("hasSecondMember")
                    else None
                ),
                "domain": reg["domain"],
                "participantCount": reg["participantCount"],
                "registrationStatus": reg["registrationStatus"],
                "paymentStatus": reg["paymentStatus"],
                "checkedIn": bool(attendance),
                "checkedInAt": iso_utc(attendance.get("checkedInAt")) if attendance else None,
                "registeredAt": iso_utc(reg.get("createdAt")),
            },
        }
    )


@public_bp.get("/qr/<token>.png")
@rate_limit(
    "qr_png",
    max_requests=100,
    window_seconds=300,
    message="QR download rate limit exceeded.",
)
def download_qr_png(token: str):
    clean = (token or "").strip()
    if len(clean) < 24:
        return ("Invalid QR token", 400)

    db = get_db()
    reg = db["registrations"].find_one({"qrTokenHash": hash_qr_token(clean)}, {"registrationId": 1})
    if not reg:
        return ("QR code not found", 404)

    env = get_env()
    verify_url = f"{env['app_base_url']}/verify/{clean}"
    png_bytes = render_qr_png_bytes(verify_url, box_size=12)
    resp = send_file(
        io.BytesIO(png_bytes),
        mimetype="image/png",
        as_attachment=True,
        download_name=f"{reg['registrationId']}-QR.png",
    )
    resp.headers["Cache-Control"] = "private, max-age=3600"
    return resp
