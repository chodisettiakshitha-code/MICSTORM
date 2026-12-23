import io
import math
import re
from datetime import datetime, timedelta, timezone

from flask import Blueprint, Response, g, jsonify, request, send_file
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from pymongo import DESCENDING

from backend.config.database import get_db
from backend.config.settings import DEFAULT_UPI_INSTRUCTIONS, EVENT_CONSTANTS, get_env
from backend.middleware.auth import require_admin_auth, require_roles
from backend.models.collections import iso_utc, parse_object_id, serialize_doc, utc_now
from backend.services.email_service import (
    send_payment_status_update_email,
    send_registration_emails,
)
from backend.utils.security import escape_csv_cell, escape_regex, hash_qr_token, sanitize_text
from backend.utils.validation import validate_settings_payload

admin_bp = Blueprint("admin", __name__, url_prefix="/api/admin")
IST = timezone(timedelta(hours=5, minutes=30))


def _build_filter(args) -> dict:
    query: dict = {}
    domain = args.get("domain", "").strip()
    if domain in EVENT_CONSTANTS["DOMAINS"]:
        query["domain"] = domain

    pay_status = args.get("paymentStatus", "").strip()
    if pay_status in {"Pending Verification", "Verified", "Rejected"}:
        query["paymentStatus"] = pay_status

    college_cat = args.get("collegeCategory", "").strip()
    if college_cat in {"MIC College", "Other College"}:
        query["collegeCategory"] = college_cat

    college = args.get("college", "").strip()
    if college:
        query["collegeName"] = {"$regex": escape_regex(college), "$options": "i"}

    search = args.get("search", "").strip()
    if search:
        rx = {"$regex": escape_regex(search), "$options": "i"}
        query["$or"] = [
            {"registrationId": rx},
            {"teamName": rx},
            {"teamLeader.email": rx},
            {"teamLeader.fullName": rx},
            {"secondMember.email": rx},
            {"transactionId": rx},
        ]
    return query


def _find_registration(db, id_param: str, projection: dict | None = None):
    oid = parse_object_id(id_param)
    flt = {"_id": oid} if oid else {"registrationId": str(id_param).strip().upper()}
    return db["registrations"].find_one(flt, projection)


def _format_ist_str(val) -> str:
    if isinstance(val, datetime):
        if val.tzinfo is None:
            val = val.replace(tzinfo=timezone.utc)
        return val.astimezone(IST).strftime("%d %b %Y, %I:%M %p IST")
    return str(val or "")


@admin_bp.get("/stats")
@require_admin_auth
def get_stats():
    db = get_db()

    totals = list(
        db["registrations"].aggregate(
            [
                {
                    "$group": {
                        "_id": None,
                        "totalRegistrations": {"$sum": 1},
                        "totalParticipants": {"$sum": "$participantCount"},
                        "singleMemberTeams": {
                            "$sum": {"$cond": [{"$eq": ["$participantCount", 1]}, 1, 0]}
                        },
                        "twoMemberTeams": {
                            "$sum": {"$cond": [{"$eq": ["$participantCount", 2]}, 1, 0]}
                        },
                        "expectedRevenue": {"$sum": "$registrationFee"},
                        "verifiedRevenue": {
                            "$sum": {
                                "$cond": [
                                    {"$eq": ["$paymentStatus", "Verified"]},
                                    "$registrationFee",
                                    0,
                                ]
                            }
                        },
                    }
                }
            ]
        )
    )
    domain_counts = list(
        db["registrations"].aggregate(
            [
                {
                    "$group": {
                        "_id": "$domain",
                        "count": {"$sum": 1},
                        "participants": {"$sum": "$participantCount"},
                    }
                }
            ]
        )
    )
    payment_counts = list(
        db["registrations"].aggregate([{"$group": {"_id": "$paymentStatus", "count": {"$sum": 1}}}])
    )
    attendance_count = db["attendance"].count_documents({})
    email_counts = list(
        db["email_notifications"].aggregate([{"$group": {"_id": "$status", "count": {"$sum": 1}}}])
    )

    t = totals[0] if totals else {
        "totalRegistrations": 0,
        "totalParticipants": 0,
        "singleMemberTeams": 0,
        "twoMemberTeams": 0,
        "expectedRevenue": 0,
        "verifiedRevenue": 0,
    }
    pay_map = {"Pending Verification": 0, "Verified": 0, "Rejected": 0}
    for row in payment_counts:
        pay_map[row["_id"]] = row["count"]

    domain_lookup = {d["_id"]: d for d in domain_counts}
    domains = [
        {
            "domain": dom,
            "count": (domain_lookup.get(dom) or {}).get("count", 0),
            "participants": (domain_lookup.get(dom) or {}).get("participants", 0),
        }
        for dom in EVENT_CONSTANTS["DOMAINS"]
    ]

    email_map = {"Sent": 0, "Failed": 0, "Skipped": 0, "Pending": 0}
    for row in email_counts:
        email_map[row["_id"]] = row["count"]

    return jsonify(
        {
            "success": True,
            "stats": {
                "totalRegistrations": t["totalRegistrations"],
                "totalParticipants": t["totalParticipants"],
                "singleMemberTeams": t["singleMemberTeams"],
                "twoMemberTeams": t["twoMemberTeams"],
                "expectedRevenue": t["expectedRevenue"],
                "verifiedRevenue": t["verifiedRevenue"],
                "pendingPayments": pay_map["Pending Verification"],
                "verifiedPayments": pay_map["Verified"],
                "rejectedPayments": pay_map["Rejected"],
                "checkedInTeams": attendance_count,
                "domains": domains,
                "emailSummary": email_map,
            },
        }
    )


@admin_bp.get("/registrations")
@require_admin_auth
def list_registrations():
    db = get_db()
    flt = _build_filter(request.args)

    try:
        page = max(1, int(request.args.get("page", 1)))
    except ValueError:
        page = 1
    try:
        limit = min(100, max(1, int(request.args.get("limit", 25))))
    except ValueError:
        limit = 25
    skip = (page - 1) * limit

    total = db["registrations"].count_documents(flt)
    items = list(
        db["registrations"]
        .find(flt, {"qrTokenPreview": 0})
        .sort("createdAt", DESCENDING)
        .skip(skip)
        .limit(limit)
    )

    reg_oids = [doc["_id"] for doc in items]
    payments = list(
        db["payment_records"].find(
            {"registration": {"$in": reg_oids}},
            {
                "registration": 1,
                "status": 1,
                "screenshot": 1,
                "verificationMethod": 1,
                "reviewedByEmail": 1,
                "reviewedAt": 1,
                "rejectionReason": 1,
            },
        )
    )
    attendances = list(
        db["attendance"].find(
            {"registration": {"$in": reg_oids}},
            {"registration": 1, "checkedInAt": 1, "checkedInByEmail": 1, "method": 1},
        )
    )

    pay_by_reg = {str(p["registration"]): serialize_doc(p) for p in payments}
    att_by_reg = {str(a["registration"]): serialize_doc(a) for a in attendances}

    enriched = []
    for doc in items:
        sdoc = serialize_doc(doc)
        sdoc["payment"] = pay_by_reg.get(sdoc["_id"])
        sdoc["attendance"] = att_by_reg.get(sdoc["_id"])
        enriched.append(sdoc)

    pages = max(1, math.ceil(total / limit))
    return jsonify(
        {
            "success": True,
            "items": enriched,
            "pagination": {"page": page, "limit": limit, "total": total, "pages": pages},
        }
    )


@admin_bp.get("/registrations/<id_param>")
@require_admin_auth
def get_registration_detail(id_param: str):
    db = get_db()
    reg = _find_registration(db, id_param)
    if not reg:
        return jsonify({"success": False, "message": "Registration not found."}), 404

    payment = db["payment_records"].find_one({"registration": reg["_id"]})
    attendance = db["attendance"].find_one({"registration": reg["_id"]})
    emails = list(
        db["email_notifications"].find({"registration": reg["_id"]}).sort("createdAt", DESCENDING)
    )

    env = get_env()
    sreg = serialize_doc(reg)
    token = reg.get("qrTokenPreview", "")
    sreg["verifyUrl"] = f"{env['app_base_url']}/verify/{token}" if token else ""
    sreg["verifyToken"] = token

    return jsonify(
        {
            "success": True,
            "registration": sreg,
            "payment": serialize_doc(payment),
            "attendance": serialize_doc(attendance),
            "emails": [serialize_doc(e) for e in emails],
        }
    )


@admin_bp.get("/screenshots/<doc_id>")
@require_admin_auth
def get_screenshot(doc_id: str):
    oid = parse_object_id(doc_id)
    if not oid:
        return jsonify({"success": False, "message": "Invalid screenshot ID."}), 400

    db = get_db()
    doc = db["payment_screenshots"].find_one({"_id": oid})
    if not doc:
        return jsonify({"success": False, "message": "Screenshot not found."}), 404

    resp = send_file(
        io.BytesIO(bytes(doc["data"])),
        mimetype=doc["mimeType"],
        as_attachment=False,
        download_name=f"{doc['registrationId']}-payment.png",
    )
    resp.headers["Cache-Control"] = "private, max-age=300"
    return resp


@admin_bp.patch("/registrations/<id_param>/payment")
@require_admin_auth
@require_roles("super_admin", "admin", "verifier")
def update_payment_status(id_param: str):
    body = request.get_json(silent=True) or {}
    status = str(body.get("status") or "").strip()
    rejection_reason = sanitize_text(body.get("rejectionReason", ""), 500)
    notify_leader = bool(body.get("notifyLeader", True))

    if status not in {"Verified", "Rejected", "Pending Verification"}:
        return (
            jsonify(
                {
                    "success": False,
                    "message": "Status must be Verified, Rejected, or Pending Verification.",
                }
            ),
            400,
        )

    db = get_db()
    reg = _find_registration(db, id_param)
    if not reg:
        return jsonify({"success": False, "message": "Registration not found."}), 404

    reg_status = (
        "Confirmed"
        if status == "Verified"
        else "Rejected"
        if status == "Rejected"
        else "Pending Payment Verification"
    )
    now = utc_now()
    db["registrations"].update_one(
        {"_id": reg["_id"]},
        {"$set": {"paymentStatus": status, "registrationStatus": reg_status, "updatedAt": now}},
    )
    db["payment_records"].update_one(
        {"registration": reg["_id"]},
        {
            "$set": {
                "status": status,
                "verificationMethod": "manual_admin",
                "verifiedAmount": reg["registrationFee"] if status == "Verified" else None,
                "reviewedBy": parse_object_id(g.admin["id"]),
                "reviewedByEmail": g.admin["email"],
                "reviewedAt": now,
                "rejectionReason": rejection_reason if status == "Rejected" else "",
                "updatedAt": now,
            }
        },
    )

    email_status = None
    if notify_leader and status in {"Verified", "Rejected"}:
        res = send_payment_status_update_email(db, reg, status, rejection_reason)
        email_status = res["status"]

    return jsonify(
        {
            "success": True,
            "message": f"Payment marked as {status}.",
            "paymentStatus": status,
            "registrationStatus": reg_status,
            "emailStatus": email_status,
        }
    )


@admin_bp.post("/registrations/<id_param>/resend-email")
@require_admin_auth
def resend_email(id_param: str):
    db = get_db()
    reg = _find_registration(db, id_param)
    if not reg:
        return jsonify({"success": False, "message": "Registration not found."}), 404

    settings = db["settings"].find_one({"key": "global"}) or {}
    env = get_env()
    token = reg.get("qrTokenPreview", "")
    verify_url = f"{env['app_base_url']}/verify/{token}" if token else ""
    result = send_registration_emails(
        db=db,
        registration=reg,
        verify_url=verify_url,
        organizer_email_override=settings.get("organizerNotificationEmail")
        or env["organizer_notification_email"],
    )
    return jsonify(
        {
            "success": True,
            "message": "Email notification resend completed.",
            "result": {
                "organizer": result["organizer"]["status"],
                "leader": result["leader"]["status"],
                "organizerError": result["organizer"].get("error", ""),
                "leaderError": result["leader"].get("error", ""),
            },
        }
    )


@admin_bp.post("/attendance/check-in")
@require_admin_auth
def check_in_attendance():
    body = request.get_json(silent=True) or {}
    raw = str(body.get("identifier") or "").strip()
    method = "qr_scan" if body.get("method") == "qr_scan" else "manual_admin"
    notes = sanitize_text(body.get("notes", ""), 300)

    if not raw:
        return jsonify({"success": False, "message": "Provide a Registration ID or QR Token."}), 400

    db = get_db()
    url_match = re.search(r"/verify/([a-fA-F0-9]{24,128})", raw)
    extracted = url_match.group(1) if url_match else raw

    if re.match(r"^MS27-", raw, re.I):
        reg = db["registrations"].find_one({"registrationId": raw.upper()})
    elif re.match(r"^[a-fA-F0-9]{24,128}$", extracted):
        reg = db["registrations"].find_one({"qrTokenHash": hash_qr_token(extracted)})
    else:
        reg = db["registrations"].find_one({"registrationId": raw.upper()})

    if not reg:
        return (
            jsonify(
                {
                    "success": False,
                    "message": "No matching registration found for this QR code or Registration ID.",
                }
            ),
            404,
        )

    if reg.get("paymentStatus") == "Rejected":
        return (
            jsonify(
                {
                    "success": False,
                    "code": "PAYMENT_REJECTED",
                    "message": f"Cannot check in {reg['registrationId']}: payment was rejected.",
                }
            ),
            400,
        )

    reg_summary = {
        "registrationId": reg["registrationId"],
        "teamName": reg["teamName"],
        "domain": reg["domain"],
        "teamLeaderName": (reg.get("teamLeader") or {}).get("fullName", ""),
        "secondMemberName": (
            (reg.get("secondMember") or {}).get("fullName")
            if reg.get("hasSecondMember")
            else None
        ),
        "participantCount": reg["participantCount"],
        "paymentStatus": reg["paymentStatus"],
    }

    existing = db["attendance"].find_one({"registration": reg["_id"]})
    if existing:
        return (
            jsonify(
                {
                    "success": False,
                    "code": "ALREADY_CHECKED_IN",
                    "message": f"Duplicate check-in prevented: {reg['registrationId']} ({reg['teamName']}) already checked in.",
                    "attendance": serialize_doc(existing),
                    "registration": reg_summary,
                }
            ),
            409,
        )

    now = utc_now()
    att_doc = {
        "registration": reg["_id"],
        "registrationId": reg["registrationId"],
        "teamName": reg["teamName"],
        "domain": reg["domain"],
        "participantCount": reg["participantCount"],
        "checkedInAt": now,
        "checkedInBy": parse_object_id(g.admin["id"]),
        "checkedInByEmail": g.admin["email"],
        "method": method,
        "notes": notes,
        "createdAt": now,
        "updatedAt": now,
    }
    res = db["attendance"].insert_one(att_doc)
    att_doc["_id"] = res.inserted_id

    return (
        jsonify(
            {
                "success": True,
                "message": f"Check-in successful for {reg['teamName']} ({reg['registrationId']})!",
                "attendance": serialize_doc(att_doc),
                "registration": reg_summary,
            }
        ),
        201,
    )


@admin_bp.get("/export/csv")
@require_admin_auth
def export_csv():
    db = get_db()
    flt = _build_filter(request.args)
    items = list(db["registrations"].find(flt).sort("createdAt", DESCENDING))

    headers = [
        "Registration ID",
        "Team Name",
        "Domain",
        "College",
        "College Category",
        "Department",
        "Year",
        "Leader Name",
        "Leader Email",
        "Leader Mobile",
        "Leader College ID",
        "Second Member Name",
        "Second Member Email",
        "Second Member Mobile",
        "Second Member College ID",
        "Participants",
        "Fee (INR)",
        "Transaction ID",
        "Payment Status",
        "Registration Status",
        "Organizer Email Status",
        "Leader Email Status",
        "Registered At",
    ]
    lines = [",".join(escape_csv_cell(h) for h in headers)]
    for r in items:
        leader = r.get("teamLeader") or {}
        second = r.get("secondMember") or {}
        eds = r.get("emailDeliveryStatus") or {}
        row = [
            r.get("registrationId"),
            r.get("teamName"),
            r.get("domain"),
            r.get("collegeName"),
            r.get("collegeCategory"),
            r.get("department"),
            r.get("yearOfStudy"),
            leader.get("fullName"),
            leader.get("email"),
            leader.get("mobile"),
            leader.get("collegeId", ""),
            second.get("fullName", ""),
            second.get("email", ""),
            second.get("mobile", ""),
            second.get("collegeId", ""),
            r.get("participantCount"),
            r.get("registrationFee"),
            r.get("transactionId"),
            r.get("paymentStatus"),
            r.get("registrationStatus"),
            (eds.get("organizer") or {}).get("status", ""),
            (eds.get("leader") or {}).get("status", ""),
            iso_utc(r.get("createdAt")) or "",
        ]
        lines.append(",".join(escape_csv_cell(c) for c in row))

    csv_body = "\r\n".join(lines)
    return Response(
        csv_body,
        mimetype="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="MIC-STORM-2027-Registrations.csv"'},
    )


@admin_bp.get("/export/excel")
@require_admin_auth
def export_excel():
    db = get_db()
    flt = _build_filter(request.args)
    items = list(db["registrations"].find(flt).sort("createdAt", DESCENDING))

    wb = Workbook()
    ws = wb.active
    ws.title = "Registrations"

    headers = [
        "Registration ID",
        "Team Name",
        "Domain",
        "College",
        "Category",
        "Department",
        "Year",
        "Leader Name",
        "Leader Email",
        "Leader Mobile",
        "Leader College ID",
        "Second Member Name",
        "Second Member Email",
        "Second Member Mobile",
        "Participants",
        "Fee (INR)",
        "Transaction ID",
        "Payment Status",
        "Reg Status",
        "Registered At",
    ]
    ws.append(headers)
    header_fill = PatternFill(start_color="07122E", end_color="07122E", fill_type="solid")
    header_font = Font(bold=True, color="FFFFFF")
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font

    for r in items:
        leader = r.get("teamLeader") or {}
        second = r.get("secondMember") or {}
        ws.append(
            [
                r.get("registrationId", ""),
                r.get("teamName", ""),
                r.get("domain", ""),
                r.get("collegeName", ""),
                r.get("collegeCategory", ""),
                r.get("department", ""),
                r.get("yearOfStudy", ""),
                leader.get("fullName", ""),
                leader.get("email", ""),
                leader.get("mobile", ""),
                leader.get("collegeId", ""),
                second.get("fullName", ""),
                second.get("email", ""),
                second.get("mobile", ""),
                r.get("participantCount", ""),
                r.get("registrationFee", ""),
                r.get("transactionId", ""),
                r.get("paymentStatus", ""),
                r.get("registrationStatus", ""),
                _format_ist_str(r.get("createdAt")),
            ]
        )

    widths = [20, 22, 22, 28, 15, 16, 12, 22, 26, 16, 18, 22, 26, 16, 12, 12, 24, 20, 24, 22]
    for i, w in enumerate(widths, start=1):
        ws.column_dimensions[ws.cell(row=1, column=i).column_letter].width = w

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return send_file(
        buf,
        mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        as_attachment=True,
        download_name="MIC-STORM-2027-Registrations.xlsx",
    )


@admin_bp.get("/settings")
@require_admin_auth
def get_settings():
    db = get_db()
    settings = db["settings"].find_one({"key": "global"})
    if not settings:
        env = get_env()
        settings = {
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
    return jsonify({"success": True, "settings": serialize_doc(settings)})


@admin_bp.put("/settings")
@require_admin_auth
@require_roles("super_admin", "admin")
def update_settings():
    body = request.get_json(silent=True)
    ok, result = validate_settings_payload(body)
    if not ok:
        return jsonify({"success": False, "message": result}), 400

    update = result
    now = utc_now()
    update["updatedByEmail"] = g.admin["email"]
    update["updatedAt"] = now

    db = get_db()
    db["settings"].update_one(
        {"key": "global"},
        {"$set": update, "$setOnInsert": {"key": "global", "createdAt": now}},
        upsert=True,
    )
    saved = db["settings"].find_one({"key": "global"})
    return jsonify(
        {"success": True, "message": "Settings saved successfully.", "settings": serialize_doc(saved)}
    )


@admin_bp.get("/email-logs")
@require_admin_auth
def get_email_logs():
    db = get_db()
    logs = list(db["email_notifications"].find({}).sort("createdAt", DESCENDING).limit(100))
    return jsonify({"success": True, "logs": [serialize_doc(l) for l in logs]})
