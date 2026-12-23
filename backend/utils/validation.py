import re
from backend.config.settings import EVENT_CONSTANTS
from backend.utils.security import sanitize_text

EMAIL_RX = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$")
INDIAN_MOBILE_RX = re.compile(r"^(?:\+?91[\s-]?)?[6-9]\d{9}$")
VALID_YEARS = {"1st Year", "2nd Year", "3rd Year", "4th Year", "PG / Other"}
VALID_COLLEGE_CATEGORIES = {"MIC College", "Other College"}
VALID_PROVIDERS = {"manual_upi", "upi", "razorpay", "cashfree"}
ALLOWED_IMAGE_MIME = {"image/png", "image/jpeg", "image/webp"}
MAX_SCREENSHOT_BYTES = 3 * 1024 * 1024  # 3 MB (safely below Vercel 4.5 MB limit)


def normalize_phone(value: object) -> str:
    digits = re.sub(r"\D", "", str(value or ""))
    if len(digits) == 12 and digits.startswith("91"):
        return digits[2:]
    return digits


def normalize_transaction_id(value: object) -> str:
    return re.sub(r"\s+", "", sanitize_text(value, 64)).upper()


def _parse_bool(value: object) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        return value.strip().lower() in {"true", "1", "yes"}
    return False


def _validate_member(raw: object, prefix: str, errors: list[dict]) -> dict | None:
    if not isinstance(raw, dict):
        errors.append({"field": prefix, "message": f"{prefix} details are required."})
        return None

    full_name = sanitize_text(raw.get("fullName"), 100)
    email = str(raw.get("email") or "").strip().lower()[:160]
    mobile_raw = sanitize_text(raw.get("mobile"), 20)
    college_id = sanitize_text(raw.get("collegeId"), 60)

    if len(full_name) < 2:
        errors.append({"field": f"{prefix}.fullName", "message": "Full Name must be at least 2 characters."})
    if not EMAIL_RX.match(email):
        errors.append({"field": f"{prefix}.email", "message": "Please provide a valid email address."})
    if not INDIAN_MOBILE_RX.match(mobile_raw):
        errors.append(
            {"field": f"{prefix}.mobile", "message": "Enter a valid 10-digit Indian mobile number."}
        )

    return {
        "fullName": full_name,
        "email": email,
        "mobile": normalize_phone(mobile_raw),
        "collegeId": college_id,
    }


def validate_registration_payload(raw_payload: object) -> tuple[bool, dict | list[dict]]:
    if not isinstance(raw_payload, dict):
        return False, [{"field": "payload", "message": "Invalid registration payload."}]

    errors: list[dict] = []

    team_name = sanitize_text(raw_payload.get("teamName"), 80)
    college_name = sanitize_text(raw_payload.get("collegeName"), 150)
    college_category = str(raw_payload.get("collegeCategory") or "").strip()
    department = sanitize_text(raw_payload.get("department"), 100)
    year_of_study = str(raw_payload.get("yearOfStudy") or "").strip()
    domain = str(raw_payload.get("domain") or "").strip()
    txn_id = normalize_transaction_id(raw_payload.get("transactionId"))
    provider_raw = str(raw_payload.get("paymentProvider") or "manual_upi").strip().lower()
    payment_provider = "manual_upi" if provider_raw == "upi" else provider_raw

    if len(team_name) < 2:
        errors.append({"field": "teamName", "message": "Team Name must be at least 2 characters."})
    if len(college_name) < 2:
        errors.append(
            {"field": "collegeName", "message": "College / Institution Name must be at least 2 characters."}
        )
    if college_category not in VALID_COLLEGE_CATEGORIES:
        errors.append(
            {
                "field": "collegeCategory",
                "message": "College category must be MIC College or Other College.",
            }
        )
    if len(department) < 2:
        errors.append(
            {"field": "department", "message": "Department / Branch must be at least 2 characters."}
        )
    if year_of_study not in VALID_YEARS:
        errors.append({"field": "yearOfStudy", "message": "Please select a valid Year of Study."})
    if domain not in EVENT_CONSTANTS["DOMAINS"]:
        errors.append(
            {"field": "domain", "message": "Please select one of the 4 official hackathon domains."}
        )
    if payment_provider not in VALID_PROVIDERS:
        payment_provider = "manual_upi"

    leader = _validate_member(raw_payload.get("teamLeader"), "teamLeader", errors)

    has_second = _parse_bool(raw_payload.get("hasSecondMember"))
    second_member = None
    if has_second:
        second_member = _validate_member(raw_payload.get("secondMember"), "secondMember", errors)
        if leader and second_member and leader["email"] and second_member["email"] == leader["email"]:
            errors.append(
                {
                    "field": "secondMember.email",
                    "message": "Second member email must be different from the team leader email.",
                }
            )

    if len(txn_id) < 8:
        errors.append(
            {
                "field": "transactionId",
                "message": "Transaction / Reference ID is required (minimum 8 characters).",
            }
        )

    if errors:
        return False, errors

    participant_count = 2 if has_second else 1
    # Server-authoritative fee calculation (NEVER trust client-sent fee!)
    expected_fee = participant_count * EVENT_CONSTANTS["FEE_PER_PERSON"]

    return True, {
        "teamName": team_name,
        "collegeName": college_name,
        "collegeCategory": college_category,
        "department": department,
        "yearOfStudy": year_of_study,
        "domain": domain,
        "teamLeader": leader,
        "hasSecondMember": has_second,
        "secondMember": second_member,
        "participantCount": participant_count,
        "registrationFee": expected_fee,
        "currency": EVENT_CONSTANTS["CURRENCY"],
        "transactionId": txn_id,
        "paymentProvider": payment_provider,
    }


def validate_transaction_id_format(transaction_id: str, provider: str = "manual_upi") -> dict:
    norm_id = normalize_transaction_id(transaction_id)
    if not norm_id:
        return {"valid": False, "reason": "Transaction ID is missing."}

    norm_provider = (
        "manual_upi"
        if str(provider or "manual_upi").lower() == "upi"
        else str(provider or "manual_upi").lower()
    )

    if norm_provider == "razorpay":
        if not re.match(r"^PAY_[A-Z0-9]{10,24}$", norm_id):
            return {
                "valid": False,
                "reason": "Invalid Razorpay payment ID format. Expected format like pay_XXXXXXXXXXXXXX.",
            }
        return {"valid": True, "normalizedId": norm_id}

    if norm_provider == "cashfree":
        if not re.match(r"^[A-Z0-9_-]{8,40}$", norm_id):
            return {
                "valid": False,
                "reason": "Invalid Cashfree reference ID format (8–40 alphanumeric characters).",
            }
        return {"valid": True, "normalizedId": norm_id}

    # Reject obvious junk/placeholder strings and repeated-digit dummy UTRs
    if (
        re.match(r"^(?:TEST|DEMO|FAKE|DUMMY|SAMPLE|MOCK|NONE|NULL|NA|N/A)[A-Z0-9_-]*$", norm_id, re.I)
        or re.match(r"^(\d)\1{7,}$", norm_id)
        or re.match(r"^12345678\d*$", norm_id)
        or re.match(r"^X{6,}$", norm_id, re.I)
    ):
        return {
            "valid": False,
            "reason": "Please enter your genuine UPI transaction / UTR reference ID.",
        }

    # Accept standard 12-digit UPI UTRs OR valid 10-30 char alphanumeric bank/app refs
    if not re.match(r"^(?:\d{12}|[A-Z0-9][A-Z0-9_-]{9,29})$", norm_id):
        return {
            "valid": False,
            "reason": "Invalid UPI transaction / UTR format. Enter a 12-digit UTR or valid 10–30 character bank reference ID.",
        }

    return {"valid": True, "normalizedId": norm_id}


def validate_image_magic_bytes(data: bytes, mime_type: str) -> bool:
    if not data or len(data) < 12:
        return False
    is_png = data[:4] == b"\x89PNG"
    is_jpeg = data[:3] == b"\xff\xd8\xff"
    is_webp = data[:4] == b"RIFF" and data[8:12] == b"WEBP"

    if mime_type == "image/png":
        return is_png
    if mime_type == "image/jpeg":
        return is_jpeg
    if mime_type == "image/webp":
        return is_webp
    return is_png or is_jpeg or is_webp


def validate_settings_payload(raw: object) -> tuple[bool, dict | str]:
    if not isinstance(raw, dict):
        return False, "Invalid settings payload."

    update: dict = {}
    str_limits = {
        "upiId": 120,
        "upiPayeeName": 120,
        "upiInstructions": 1000,
        "registrationDeadlineIso": 50,
        "registrationDeadlineLabel": 80,
        "eventDateLabel": 80,
        "eventTiming": 80,
        "venue": 300,
    }
    for key, max_len in str_limits.items():
        if key in raw and raw[key] is not None:
            update[key] = sanitize_text(raw[key], max_len)

    if "organizerNotificationEmail" in raw:
        email = str(raw.get("organizerNotificationEmail") or "").strip().lower()
        if email and not EMAIL_RX.match(email):
            return False, "Organizer notification email must be a valid email address."
        update["organizerNotificationEmail"] = email

    if "registrationsOpen" in raw:
        update["registrationsOpen"] = bool(raw["registrationsOpen"])

    if "paymentProvider" in raw:
        prov = str(raw["paymentProvider"]).strip().lower()
        if prov not in {"manual_upi", "razorpay", "cashfree"}:
            return False, "Payment provider must be manual_upi, razorpay, or cashfree."
        update["paymentProvider"] = prov

    if "paymentQrDataUrl" in raw and raw["paymentQrDataUrl"] is not None:
        qr_val = str(raw["paymentQrDataUrl"]).strip()
        if len(qr_val) > 1_500_000:
            return False, "Payment QR image exceeds maximum size."
        if qr_val:
            is_data_url = bool(
                re.match(r"^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$", qr_val)
            )
            is_https = bool(re.match(r"^https://[^\s]+$", qr_val))
            if not is_data_url and not is_https:
                return False, "Payment QR must be a valid PNG/JPEG/WebP image upload or HTTPS URL."
        update["paymentQrDataUrl"] = qr_val

    return True, update
