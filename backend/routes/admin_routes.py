import io
import math
import re
from datetime import datetime, timedelta, timezone

from flask import Blueprint, Response, g, jsonify, request, send_file
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill

from backend.config.database import get_db
from backend.config.settings import DEFAULT_UPI_INSTRUCTIONS, EVENT_CONSTANTS, get_env
from backend.middleware.auth import require_admin_auth, require_roles
from backend.models.helpers import (
    attendance_row_to_api,
    email_log_row_to_api,
    new_id,
    payment_row_to_api,
    registration_row_to_api,
    settings_row_to_api,
    utc_now_iso,
)
from backend.services.email_service import (
    send_payment_status_update_email,
    send_registration_emails,
)
from backend.utils.security import escape_csv_cell, hash_qr_token, sanitize_text
from backend.utils.validation import validate_settings_payload

admin_bp = Blueprint("admin", __name__, url_prefix="/api/admin")
IST = timezone(timedelta(hours=5, minutes=30))


def _build_where(args) -> tuple[str, list]:
    clauses: list[str] = []
    params: list = []

    domain = args.get("domain", "").strip()
    if domain in EVENT_CONSTANTS["DOMAINS"]:
        clauses.append("domain = ?")
        params.append(domain)

    pay_status = args.get("paymentStatus", "").strip()
    if pay_status in {"Pending Verification", "Verified", "Rejected"}:
        clauses.append("payment_status = ?")
        params.append(pay_status)

    college_cat = args.get("collegeCategory", "").strip()
    if college_cat in {"MIC College", "Other College"}:
        clauses.append("college_category = ?")
        params.append(college_cat)

    college = args.get("college", "").strip().lower()
    if college:
        clauses.append("LOWER(college_name) LIKE ?")
        params.append(f"%{college}%")

    search = args.get("search", "").strip().lower()
    if search:
        like = f"%{search}%"
        clauses.append(
            "("
            "LOWER(registration_id) LIKE ? OR "
            "LOWER(team_name) LIKE ? OR "
            "LOWER(leader_email) LIKE ? OR "
            "LOWER(leader_full_name) LIKE ? OR "
            "LOWER(COALESCE(second_email, '')) LIKE ? OR "
            "LOWER(transaction_id) LIKE ?"
            ")"
        )
        params.extend([like, like, like, like, like, like])

    if not clauses:
        return "", []
    return "WHERE " + " AND ".join(clauses), params


def _find_reg_row(db, id_param: str):
    row = db.fetch_one("SELECT * FROM registrations WHERE id = ?", (id_param,))
    if row:
        return row
    return db.fetch_one("SELECT * FROM registrations WHERE registration_id = ?", (str(id_param).strip().upper(),))


def _format_ist_str(val) -> str:
    if not val:
        return ""
    try:
        dt = datetime.fromisoformat(str(val).replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(IST).strftime("%d %b %Y, %I:%M %p IST")
    except ValueError:
        return str(val)


@admin_bp.get("/stats")
@require_admin_auth
def get_stats():
    db = get_db()

    totals = db.fetch_one(
        """
        SELECT
            COUNT(*) AS total_registrations,
            COALESCE(SUM(participant_count), 0) AS total_participants,
            COALESCE(SUM(CASE WHEN participant_count = 1 THEN 1 ELSE 0 END), 0) AS single_member_teams,
            COALESCE(SUM(CASE WHEN participant_count = 2 THEN 1 ELSE 0 END), 0) AS two_member_teams,
            COALESCE(SUM(registration_fee), 0) AS expected_revenue,
            COALESCE(SUM(CASE WHEN payment_status = 'Verified' THEN registration_fee ELSE 0 END), 0) AS verified_revenue,
            COALESCE(SUM(CASE WHEN payment_status = 'Pending Verification' THEN 1 ELSE 0 END), 0) AS pending_payments,
            COALESCE(SUM(CASE WHEN payment_status = 'Verified' THEN 1 ELSE 0 END), 0) AS verified_payments,
            COALESCE(SUM(CASE WHEN payment_status = 'Rejected' THEN 1 ELSE 0 END), 0) AS rejected_payments
        FROM registrations
        """
    ) or {}

    domain_rows = db.fetch_all(
        """
        SELECT domain, COUNT(*) AS cnt, COALESCE(SUM(participant_count), 0) AS participants
        FROM registrations
        GROUP BY domain
        """
    )
    domain_lookup = {r["domain"]: r for r in domain_rows}
    domains = [
        {
            "domain": dom,
            "count": int((domain_lookup.get(dom) or {}).get("cnt", 0)),
            "participants": int((domain_lookup.get(dom) or {}).get("participants", 0)),
        }
        for dom in EVENT_CONSTANTS["DOMAINS"]
    ]

    att_row = db.fetch_one("SELECT COUNT(*) AS cnt FROM attendance") or {"cnt": 0}
    email_rows = db.fetch_all("SELECT status, COUNT(*) AS cnt FROM email_notifications GROUP BY status")
    email_map = {"Sent": 0, "Failed": 0, "Skipped": 0, "Pending": 0}
    for er in email_rows:
        email_map[er["status"]] = int(er["cnt"])

    return jsonify(
        {
            "success": True,
            "stats": {
                "totalRegistrations": int(totals.get("total_registrations") or 0),
                "totalParticipants": int(totals.get("total_participants") or 0),
                "singleMemberTeams": int(totals.get("single_member_teams") or 0),
                "twoMemberTeams": int(totals.get("two_member_teams") or 0),
                "expectedRevenue": int(totals.get("expected_revenue") or 0),
                "verifiedRevenue": int(totals.get("verified_revenue") or 0),
                "pendingPayments": int(totals.get("pending_payments") or 0),
                "verifiedPayments": int(totals.get("verified_payments") or 0),
                "rejectedPayments": int(totals.get("rejected_payments") or 0),
                "checkedInTeams": int(att_row.get("cnt") or 0),
                "domains": domains,
                "emailSummary": email_map,
            },
        }
    )


@admin_bp.get("/registrations")
@require_admin_auth
def list_registrations():
    db = get_db()
    where_sql, params = _build_where(request.args)

    try:
        page = max(1, int(request.args.get("page", 1)))
    except ValueError:
        page = 1
    try:
        limit = min(100, max(1, int(request.args.get("limit", 25))))
    except ValueError:
        limit = 25
    offset = (page - 1) * limit

    count_row = db.fetch_one(f"SELECT COUNT(*) AS cnt FROM registrations {where_sql}", params)
    total = int((count_row or {}).get("cnt") or 0)

    rows = db.fetch_all(
        f"SELECT * FROM registrations {where_sql} ORDER BY created_at DESC LIMIT ? OFFSET ?",
        [*params, limit, offset],
    )

    items = []
    for row in rows:
        reg_api = registration_row_to_api(row, include_qr_token=False)
        pay_row = db.fetch_one("SELECT * FROM payment_records WHERE registration_pk = ?", (row["id"],))
        att_row = db.fetch_one("SELECT * FROM attendance WHERE registration_pk = ?", (row["id"],))
        reg_api["payment"] = payment_row_to_api(pay_row)
        reg_api["attendance"] = attendance_row_to_api(att_row)
        items.append(reg_api)

    pages = max(1, math.ceil(total / limit))
    return jsonify(
        {
            "success": True,
            "items": items,
            "pagination": {"page": page, "limit": limit, "total": total, "pages": pages},
        }
    )


@admin_bp.get("/registrations/<id_param>")
@require_admin_auth
def get_registration_detail(id_param: str):
    db = get_db()
    row = _find_reg_row(db, id_param)
    if not row:
        return jsonify({"success": False, "message": "Registration not found."}), 404

    pay_row = db.fetch_one("SELECT * FROM payment_records WHERE registration_pk = ?", (row["id"],))
    att_row = db.fetch_one("SELECT * FROM attendance WHERE registration_pk = ?", (row["id"],))
    email_rows = db.fetch_all(
        "SELECT * FROM email_notifications WHERE registration_pk = ? ORDER BY created_at DESC",
        (row["id"],),
    )

    env = get_env()
    reg_api = registration_row_to_api(row, include_qr_token=True)
    token = reg_api.get("qrTokenPreview", "")
    reg_api["verifyUrl"] = f"{env['app_base_url']}/verify/{token}" if token else ""
    reg_api["verifyToken"] = token

    return jsonify(
        {
            "success": True,
            "registration": reg_api,
            "payment": payment_row_to_api(pay_row),
            "attendance": attendance_row_to_api(att_row),
            "emails": [email_log_row_to_api(e) for e in email_rows],
        }
    )


@admin_bp.get("/screenshots/<doc_id>")
@require_admin_auth
def get_screenshot(doc_id: str):
    db = get_db()
    doc = db.fetch_one("SELECT registration_id, mime_type, data FROM payment_screenshots WHERE id = ?", (doc_id,))
    if not doc:
        return jsonify({"success": False, "message": "Screenshot not found."}), 404

    raw_bytes = bytes(doc["data"])
    resp = send_file(
        io.BytesIO(raw_bytes),
        mimetype=doc["mime_type"],
        as_attachment=False,
        download_name=f"{doc['registration_id']}-payment.png",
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
    row = _find_reg_row(db, id_param)
    if not row:
        return jsonify({"success": False, "message": "Registration not found."}), 404

    reg_status = (
        "Confirmed"
        if status == "Verified"
        else "Rejected"
        if status == "Rejected"
        else "Pending Payment Verification"
    )
    now = utc_now_iso()
    db.execute(
        "UPDATE registrations SET payment_status = ?, registration_status = ?, updated_at = ? WHERE id = ?",
        (status, reg_status, now, row["id"]),
    )
    db.execute(
        """
        UPDATE payment_records
        SET status = ?, verification_method = ?, verified_amount = ?,
            reviewed_by = ?, reviewed_by_email = ?, reviewed_at = ?,
            rejection_reason = ?, updated_at = ?
        WHERE registration_pk = ?
        """,
        (
            status,
            "manual_admin",
            int(row["registration_fee"]) if status == "Verified" else None,
            g.admin["id"],
            g.admin["email"],
            now,
            rejection_reason if status == "Rejected" else "",
            now,
            row["id"],
        ),
    )

    email_status = None
    if notify_leader and status in {"Verified", "Rejected"}:
        reg_api = registration_row_to_api(row)
        try:
            res = send_payment_status_update_email(db, reg_api, status, rejection_reason)
            email_status = res["status"]
        except Exception:
            email_status = "Failed"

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
    row = _find_reg_row(db, id_param)
    if not row:
        return jsonify({"success": False, "message": "Registration not found."}), 404

    settings_row = db.fetch_one("SELECT organizer_notification_email FROM settings WHERE key = ?", ("global",))
    env = get_env()
    reg_api = registration_row_to_api(row, include_qr_token=True)
    token = reg_api.get("qrTokenPreview", "")
    verify_url = f"{env['app_base_url']}/verify/{token}" if token else ""
    result = send_registration_emails(
        db=db,
        registration=reg_api,
        verify_url=verify_url,
        organizer_email_override=(settings_row or {}).get("organizer_notification_email")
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
        row = db.fetch_one("SELECT * FROM registrations WHERE registration_id = ?", (raw.upper(),))
    elif re.match(r"^[a-fA-F0-9]{24,128}$", extracted):
        row = db.fetch_one("SELECT * FROM registrations WHERE qr_token_hash = ?", (hash_qr_token(extracted),))
    else:
        row = db.fetch_one("SELECT * FROM registrations WHERE registration_id = ?", (raw.upper(),))

    if not row:
        return (
            jsonify(
                {
                    "success": False,
                    "message": "No matching registration found for this QR code or Registration ID.",
                }
            ),
            404,
        )

    if row.get("payment_status") == "Rejected":
        return (
            jsonify(
                {
                    "success": False,
                    "code": "PAYMENT_REJECTED",
                    "message": f"Cannot check in {row['registration_id']}: payment was rejected.",
                }
            ),
            400,
        )

    reg_summary = {
        "registrationId": row["registration_id"],
        "teamName": row["team_name"],
        "domain": row["domain"],
        "teamLeaderName": row["leader_full_name"],
        "secondMemberName": row["second_full_name"] if row["has_second_member"] else None,
        "participantCount": int(row["participant_count"]),
        "paymentStatus": row["payment_status"],
    }

    existing = db.fetch_one("SELECT * FROM attendance WHERE registration_pk = ?", (row["id"],))
    if existing:
        return (
            jsonify(
                {
                    "success": False,
                    "code": "ALREADY_CHECKED_IN",
                    "message": f"Duplicate check-in prevented: {row['registration_id']} ({row['team_name']}) already checked in.",
                    "attendance": attendance_row_to_api(existing),
                    "registration": reg_summary,
                }
            ),
            409,
        )

    att_id = new_id()
    now = utc_now_iso()
    db.execute(
        """
        INSERT INTO attendance
        (id, registration_pk, registration_id, team_name, domain, participant_count,
         checked_in_at, checked_in_by, checked_in_by_email, method, notes, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            att_id,
            row["id"],
            row["registration_id"],
            row["team_name"],
            row["domain"],
            int(row["participant_count"]),
            now,
            g.admin["id"],
            g.admin["email"],
            method,
            notes,
            now,
            now,
        ),
    )
    saved = db.fetch_one("SELECT * FROM attendance WHERE id = ?", (att_id,))

    return (
        jsonify(
            {
                "success": True,
                "message": f"Check-in successful for {row['team_name']} ({row['registration_id']})!",
                "attendance": attendance_row_to_api(saved),
                "registration": reg_summary,
            }
        ),
        201,
    )


@admin_bp.get("/export/csv")
@require_admin_auth
def export_csv():
    db = get_db()
    where_sql, params = _build_where(request.args)
    rows = db.fetch_all(f"SELECT * FROM registrations {where_sql} ORDER BY created_at DESC", params)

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
    for r in rows:
        csv_row = [
            r.get("registration_id"),
            r.get("team_name"),
            r.get("domain"),
            r.get("college_name"),
            r.get("college_category"),
            r.get("department"),
            r.get("year_of_study"),
            r.get("leader_full_name"),
            r.get("leader_email"),
            r.get("leader_mobile"),
            r.get("leader_college_id", ""),
            r.get("second_full_name") or "",
            r.get("second_email") or "",
            r.get("second_mobile") or "",
            r.get("second_college_id") or "",
            r.get("participant_count"),
            r.get("registration_fee"),
            r.get("transaction_id"),
            r.get("payment_status"),
            r.get("registration_status"),
            r.get("email_org_status", ""),
            r.get("email_leader_status", ""),
            r.get("created_at") or "",
        ]
        lines.append(",".join(escape_csv_cell(c) for c in csv_row))

    return Response(
        "\r\n".join(lines),
        mimetype="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="MIC-STORM-2027-Registrations.csv"'},
    )


@admin_bp.get("/export/excel")
@require_admin_auth
def export_excel():
    db = get_db()
    where_sql, params = _build_where(request.args)
    rows = db.fetch_all(f"SELECT * FROM registrations {where_sql} ORDER BY created_at DESC", params)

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

    for r in rows:
        ws.append(
            [
                r.get("registration_id", ""),
                r.get("team_name", ""),
                r.get("domain", ""),
                r.get("college_name", ""),
                r.get("college_category", ""),
                r.get("department", ""),
                r.get("year_of_study", ""),
                r.get("leader_full_name", ""),
                r.get("leader_email", ""),
                r.get("leader_mobile", ""),
                r.get("leader_college_id", ""),
                r.get("second_full_name") or "",
                r.get("second_email") or "",
                r.get("second_mobile") or "",
                r.get("participant_count", ""),
                r.get("registration_fee", ""),
                r.get("transaction_id", ""),
                r.get("payment_status", ""),
                r.get("registration_status", ""),
                _format_ist_str(r.get("created_at")),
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
    row = db.fetch_one("SELECT * FROM settings WHERE key = ?", ("global",))
    if row:
        return jsonify({"success": True, "settings": settings_row_to_api(row)})

    env = get_env()
    return jsonify(
        {
            "success": True,
            "settings": {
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
            },
        }
    )


@admin_bp.put("/settings")
@require_admin_auth
@require_roles("super_admin", "admin")
def update_settings():
    body = request.get_json(silent=True)
    ok, result = validate_settings_payload(body)
    if not ok:
        return jsonify({"success": False, "message": result}), 400

    db = get_db()
    existing = db.fetch_one("SELECT * FROM settings WHERE key = ?", ("global",))
    env = get_env()
    now = utc_now_iso()

    def pick(camel_key: str, snake_key: str, default_val):
        if camel_key in result:
            return result[camel_key]
        if existing and existing.get(snake_key) is not None:
            return existing[snake_key]
        return default_val

    vals = (
        pick("upiId", "upi_id", env["default_upi_id"]),
        pick("upiPayeeName", "upi_payee_name", env["default_upi_payee_name"]),
        pick("upiInstructions", "upi_instructions", DEFAULT_UPI_INSTRUCTIONS),
        pick("paymentQrDataUrl", "payment_qr_data_url", ""),
        pick("registrationDeadlineIso", "registration_deadline_iso", EVENT_CONSTANTS["REGISTRATION_DEADLINE_ISO"]),
        pick("registrationDeadlineLabel", "registration_deadline_label", EVENT_CONSTANTS["REGISTRATION_DEADLINE_LABEL"]),
        pick("eventDateLabel", "event_date_label", EVENT_CONSTANTS["EVENT_DATE_LABEL"]),
        pick("eventTiming", "event_timing", EVENT_CONSTANTS["EVENT_TIMING"]),
        pick("venue", "venue", EVENT_CONSTANTS["VENUE"]),
        pick("organizerNotificationEmail", "organizer_notification_email", env["organizer_notification_email"]),
        1 if pick("registrationsOpen", "registrations_open", True) else 0,
        pick("paymentProvider", "payment_provider", env["payment_verification_provider"]),
        g.admin["email"],
        now,
    )

    if existing:
        db.execute(
            """
            UPDATE settings
            SET upi_id=?, upi_payee_name=?, upi_instructions=?, payment_qr_data_url=?,
                registration_deadline_iso=?, registration_deadline_label=?,
                event_date_label=?, event_timing=?, venue=?,
                organizer_notification_email=?, registrations_open=?,
                payment_provider=?, updated_by_email=?, updated_at=?
            WHERE key='global'
            """,
            vals,
        )
    else:
        db.execute(
            """
            INSERT INTO settings (
                key, upi_id, upi_payee_name, upi_instructions, payment_qr_data_url,
                registration_deadline_iso, registration_deadline_label,
                event_date_label, event_timing, venue,
                organizer_notification_email, registrations_open,
                payment_provider, updated_by_email, created_at, updated_at
            ) VALUES ('global', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (*vals, now),
        )

    saved = db.fetch_one("SELECT * FROM settings WHERE key = ?", ("global",))
    return jsonify(
        {
            "success": True,
            "message": "Settings saved successfully.",
            "settings": settings_row_to_api(saved),
        }
    )


@admin_bp.get("/email-logs")
@require_admin_auth
def get_email_logs():
    db = get_db()
    rows = db.fetch_all("SELECT * FROM email_notifications ORDER BY created_at DESC LIMIT 100")
    return jsonify({"success": True, "logs": [email_log_row_to_api(r) for r in rows]})
