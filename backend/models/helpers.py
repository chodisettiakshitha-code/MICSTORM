"""Row mapping helpers converting SQL rows to exact API JSON contracts."""
import uuid
from datetime import datetime, timezone
from typing import Any


def new_id() -> str:
    return uuid.uuid4().hex


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def utc_now_iso() -> str:
    return utc_now().isoformat().replace("+00:00", "Z")


def iso_utc(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.isoformat().replace("+00:00", "Z")
    return str(value)


def registration_row_to_api(row: dict | None, include_qr_token: bool = False) -> dict | None:
    if not row:
        return None
    has_second = bool(row.get("has_second_member"))
    second_member = (
        {
            "fullName": row.get("second_full_name") or "",
            "email": row.get("second_email") or "",
            "mobile": row.get("second_mobile") or "",
            "collegeId": row.get("second_college_id") or "",
        }
        if has_second
        else None
    )
    out = {
        "_id": row["id"],
        "id": row["id"],
        "registrationId": row["registration_id"],
        "teamName": row["team_name"],
        "collegeName": row["college_name"],
        "collegeCategory": row["college_category"],
        "department": row["department"],
        "yearOfStudy": row["year_of_study"],
        "domain": row["domain"],
        "teamLeader": {
            "fullName": row["leader_full_name"],
            "email": row["leader_email"],
            "mobile": row["leader_mobile"],
            "collegeId": row.get("leader_college_id") or "",
        },
        "hasSecondMember": has_second,
        "secondMember": second_member,
        "participantCount": int(row["participant_count"]),
        "registrationFee": int(row["registration_fee"]),
        "currency": row.get("currency") or "INR",
        "transactionId": row["transaction_id"],
        "paymentStatus": row["payment_status"],
        "registrationStatus": row["registration_status"],
        "qrCodeDataUrl": row.get("qr_code_data_url") or "",
        "emailDeliveryStatus": {
            "organizer": {
                "status": row.get("email_org_status") or "Pending",
                "sentAt": row.get("email_org_sent_at"),
                "lastError": row.get("email_org_last_error") or "",
            },
            "leader": {
                "status": row.get("email_leader_status") or "Pending",
                "sentAt": row.get("email_leader_sent_at"),
                "lastError": row.get("email_leader_last_error") or "",
            },
        },
        "notes": row.get("notes") or "",
        "createdAt": row.get("created_at"),
        "updatedAt": row.get("updated_at"),
    }
    if include_qr_token:
        out["qrTokenPreview"] = row.get("qr_token_preview") or ""
    return out


def payment_row_to_api(row: dict | None) -> dict | None:
    if not row:
        return None
    return {
        "_id": row["id"],
        "id": row["id"],
        "registration": row["registration_pk"],
        "registrationId": row["registration_id"],
        "transactionId": row["transaction_id"],
        "provider": row.get("provider") or "manual_upi",
        "expectedAmount": int(row["expected_amount"]),
        "verifiedAmount": row.get("verified_amount"),
        "currency": row.get("currency") or "INR",
        "status": row["status"],
        "verificationMethod": row.get("verification_method") or "pending",
        "providerResponseSummary": row.get("provider_response_summary") or "",
        "screenshot": {
            "storageProvider": row.get("screenshot_storage_provider") or "none",
            "url": row.get("screenshot_url") or "",
            "publicId": row.get("screenshot_public_id") or "",
            "mimeType": row.get("screenshot_mime_type") or "",
            "sizeBytes": int(row.get("screenshot_size_bytes") or 0),
            "originalName": row.get("screenshot_original_name") or "",
            "screenshotDocId": row.get("screenshot_doc_id"),
        },
        "reviewedBy": row.get("reviewed_by"),
        "reviewedByEmail": row.get("reviewed_by_email") or "",
        "reviewedAt": row.get("reviewed_at"),
        "rejectionReason": row.get("rejection_reason") or "",
        "createdAt": row.get("created_at"),
        "updatedAt": row.get("updated_at"),
    }


def attendance_row_to_api(row: dict | None) -> dict | None:
    if not row:
        return None
    return {
        "_id": row["id"],
        "id": row["id"],
        "registration": row["registration_pk"],
        "registrationId": row["registration_id"],
        "teamName": row["team_name"],
        "domain": row["domain"],
        "participantCount": int(row["participant_count"]),
        "checkedInAt": row.get("checked_in_at"),
        "checkedInBy": row.get("checked_in_by"),
        "checkedInByEmail": row.get("checked_in_by_email") or "",
        "method": row.get("method") or "manual_admin",
        "notes": row.get("notes") or "",
        "createdAt": row.get("created_at"),
    }


def email_log_row_to_api(row: dict | None) -> dict | None:
    if not row:
        return None
    return {
        "_id": row["id"],
        "id": row["id"],
        "registration": row["registration_pk"],
        "registrationId": row["registration_id"],
        "recipientType": row["recipient_type"],
        "to": row["recipient_email"],
        "subject": row["subject"],
        "provider": row["provider"],
        "status": row["status"],
        "attempts": int(row.get("attempts") or 0),
        "messageId": row.get("message_id") or "",
        "lastError": row.get("last_error") or "",
        "sentAt": row.get("sent_at"),
        "createdAt": row.get("created_at"),
    }


def settings_row_to_api(row: dict | None) -> dict | None:
    if not row:
        return None
    return {
        "upiId": row.get("upi_id") or "",
        "upiPayeeName": row.get("upi_payee_name") or "",
        "upiInstructions": row.get("upi_instructions") or "",
        "paymentQrDataUrl": row.get("payment_qr_data_url") or "",
        "registrationDeadlineIso": row.get("registration_deadline_iso") or "",
        "registrationDeadlineLabel": row.get("registration_deadline_label") or "",
        "eventDateLabel": row.get("event_date_label") or "",
        "eventTiming": row.get("event_timing") or "",
        "venue": row.get("venue") or "",
        "organizerNotificationEmail": row.get("organizer_notification_email") or "",
        "registrationsOpen": bool(row.get("registrations_open", 1)),
        "paymentProvider": row.get("payment_provider") or "manual_upi",
        "updatedByEmail": row.get("updated_by_email") or "",
        "updatedAt": row.get("updated_at"),
    }
