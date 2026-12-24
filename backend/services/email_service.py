import logging
import smtplib
import ssl
import time
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage

import requests

from backend.config.database import DatabaseClient
from backend.config.settings import EVENT_CONSTANTS, get_env
from backend.models.helpers import new_id, utc_now, utc_now_iso
from backend.utils.security import escape_html

logger = logging.getLogger("micstorm.email")
IST = timezone(timedelta(hours=5, minutes=30))


def _active_provider(env: dict) -> str:
    has_smtp = bool(env["smtp_host"] and env["smtp_user"] and env["smtp_pass"])
    has_resend = bool(env["resend_api_key"] and env["smtp_from_email"])
    if env["email_provider"] == "resend" and has_resend:
        return "resend"
    if has_smtp:
        return "smtp"
    if has_resend:
        return "resend"
    return "unconfigured"


def _fmt_ist(val) -> str:
    dt = None
    if isinstance(val, datetime):
        dt = val
    elif isinstance(val, str) and val:
        try:
            dt = datetime.fromisoformat(val.replace("Z", "+00:00"))
        except ValueError:
            dt = None
    if dt is None:
        dt = utc_now()
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(IST).strftime("%d %b %Y, %I:%M:%S %p IST")


def _organizer_html(reg: dict) -> str:
    leader = reg.get("teamLeader") or {}
    second = reg.get("secondMember")
    if reg.get("hasSecondMember") and second:
        second_html = f"""
        <tr><td colspan="2" style="padding:12px 0 6px;color:#00b4ff;font-weight:700;font-size:13px;border-top:1px solid #162a5a;">SECOND MEMBER DETAILS</td></tr>
        <tr><td style="padding:5px 0;color:#94a3b8;">Full Name</td><td style="padding:5px 0;color:#f8fafc;font-weight:600;">{escape_html(second.get("fullName"))}</td></tr>
        <tr><td style="padding:5px 0;color:#94a3b8;">Email</td><td style="padding:5px 0;color:#f8fafc;">{escape_html(second.get("email"))}</td></tr>
        <tr><td style="padding:5px 0;color:#94a3b8;">Mobile</td><td style="padding:5px 0;color:#f8fafc;">{escape_html(second.get("mobile"))}</td></tr>
        <tr><td style="padding:5px 0;color:#94a3b8;">College ID</td><td style="padding:5px 0;color:#f8fafc;">{escape_html(second.get("collegeId") or "Not provided")}</td></tr>
        """
    else:
        second_html = """
        <tr><td style="padding:8px 0;color:#94a3b8;border-top:1px solid #162a5a;">Second Member</td><td style="padding:8px 0;color:#cbd5e1;border-top:1px solid #162a5a;">Individual Registration (1 Participant)</td></tr>
        """

    return f"""
    <div style="font-family:Inter,Arial,sans-serif;background:#040b1f;color:#f8fafc;padding:28px;border-radius:12px;max-width:640px;margin:0 auto;border:1px solid #0e2d68;">
      <div style="border-bottom:2px solid #00b4ff;padding-bottom:14px;margin-bottom:20px;">
        <p style="margin:0;color:#ff9500;font-size:11px;letter-spacing:2px;font-weight:700;">{escape_html(EVENT_CONSTANTS["COLLEGE"])} × {escape_html(EVENT_CONSTANTS["PARTNER"])}</p>
        <h1 style="margin:6px 0 0;font-size:22px;color:#ffffff;">New {escape_html(EVENT_CONSTANTS["EVENT_NAME"])} Registration</h1>
        <p style="margin:6px 0 0;color:#38d2ff;font-family:monospace;font-size:15px;">ID: {escape_html(reg.get("registrationId"))}</p>
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:14px;">
        <tr><td style="padding:5px 0;color:#94a3b8;width:40%;">Registration ID</td><td style="padding:5px 0;color:#ffd60a;font-weight:700;font-family:monospace;">{escape_html(reg.get("registrationId"))}</td></tr>
        <tr><td style="padding:5px 0;color:#94a3b8;">Team Name</td><td style="padding:5px 0;color:#f8fafc;font-weight:600;">{escape_html(reg.get("teamName"))}</td></tr>
        <tr><td style="padding:5px 0;color:#94a3b8;">College Name</td><td style="padding:5px 0;color:#f8fafc;">{escape_html(reg.get("collegeName"))} ({escape_html(reg.get("collegeCategory"))})</td></tr>
        <tr><td style="padding:5px 0;color:#94a3b8;">Department</td><td style="padding:5px 0;color:#f8fafc;">{escape_html(reg.get("department"))} • {escape_html(reg.get("yearOfStudy"))}</td></tr>
        <tr><td style="padding:5px 0;color:#94a3b8;">Selected Domain</td><td style="padding:5px 0;color:#38d2ff;font-weight:700;">{escape_html(reg.get("domain"))}</td></tr>
        <tr><td colspan="2" style="padding:12px 0 6px;color:#00b4ff;font-weight:700;font-size:13px;border-top:1px solid #162a5a;">TEAM LEADER DETAILS</td></tr>
        <tr><td style="padding:5px 0;color:#94a3b8;">Full Name</td><td style="padding:5px 0;color:#f8fafc;font-weight:600;">{escape_html(leader.get("fullName"))}</td></tr>
        <tr><td style="padding:5px 0;color:#94a3b8;">Email</td><td style="padding:5px 0;color:#f8fafc;">{escape_html(leader.get("email"))}</td></tr>
        <tr><td style="padding:5px 0;color:#94a3b8;">Mobile</td><td style="padding:5px 0;color:#f8fafc;">{escape_html(leader.get("mobile"))}</td></tr>
        <tr><td style="padding:5px 0;color:#94a3b8;">College ID</td><td style="padding:5px 0;color:#f8fafc;">{escape_html(leader.get("collegeId") or "Not provided")}</td></tr>
        {second_html}
        <tr><td colspan="2" style="padding:12px 0 6px;color:#ff9500;font-weight:700;font-size:13px;border-top:1px solid #162a5a;">PAYMENT & SUMMARY</td></tr>
        <tr><td style="padding:5px 0;color:#94a3b8;">Number of Participants</td><td style="padding:5px 0;color:#f8fafc;font-weight:600;">{escape_html(reg.get("participantCount"))}</td></tr>
        <tr><td style="padding:5px 0;color:#94a3b8;">Registration Fee</td><td style="padding:5px 0;color:#ffd60a;font-weight:700;">₹{escape_html(reg.get("registrationFee"))}</td></tr>
        <tr><td style="padding:5px 0;color:#94a3b8;">Transaction ID</td><td style="padding:5px 0;color:#f8fafc;font-family:monospace;">{escape_html(reg.get("transactionId"))}</td></tr>
        <tr><td style="padding:5px 0;color:#94a3b8;">Payment Status</td><td style="padding:5px 0;color:#fbbf24;font-weight:700;">{escape_html(reg.get("paymentStatus"))}</td></tr>
        <tr><td style="padding:5px 0;color:#94a3b8;">Registered At (IST)</td><td style="padding:5px 0;color:#cbd5e1;">{escape_html(_fmt_ist(reg.get("createdAt")))}</td></tr>
      </table>
    </div>
    """


def _leader_html(reg: dict, verify_url: str) -> str:
    leader = reg.get("teamLeader") or {}
    second = reg.get("secondMember")
    members = (
        f"{escape_html(leader.get('fullName'))} & {escape_html(second.get('fullName'))}"
        if reg.get("hasSecondMember") and second
        else escape_html(leader.get("fullName"))
    )
    btn_html = (
        f'<p style="text-align:center;margin:22px 0;"><a href="{escape_html(verify_url)}" '
        f'style="display:inline-block;background:linear-gradient(90deg,#0088d6,#00b4ff);color:#020612;'
        f'text-decoration:none;font-weight:700;padding:12px 24px;border-radius:8px;">Open Verification Pass</a></p>'
        if verify_url
        else ""
    )
    return f"""
    <div style="font-family:Inter,Arial,sans-serif;background:#040b1f;color:#f8fafc;padding:28px;border-radius:12px;max-width:620px;margin:0 auto;border:1px solid #0e2d68;">
      <div style="border-bottom:2px solid #ff6b00;padding-bottom:14px;margin-bottom:20px;">
        <p style="margin:0;color:#38d2ff;font-size:11px;letter-spacing:2px;font-weight:700;">{escape_html(EVENT_CONSTANTS["MAIN_TAGLINE"])}</p>
        <h1 style="margin:6px 0 0;font-size:22px;color:#ffffff;">Application Received — {escape_html(EVENT_CONSTANTS["EVENT_NAME"])}</h1>
        <p style="margin:6px 0 0;color:#ffd60a;font-family:monospace;font-size:15px;">Registration ID: {escape_html(reg.get("registrationId"))}</p>
      </div>
      <p style="font-size:14px;color:#cbd5e1;line-height:1.6;">
        Hi <strong>{escape_html(leader.get("fullName"))}</strong>,<br/>
        Thank you for registering team <strong>{escape_html(reg.get("teamName"))}</strong> for <strong>{escape_html(EVENT_CONSTANTS["EVENT_NAME"])}</strong>.
      </p>
      <table style="width:100%;border-collapse:collapse;font-size:14px;margin:16px 0;background:#07122e;border-radius:8px;">
        <tr><td style="padding:8px 14px;color:#94a3b8;">Domain</td><td style="padding:8px 14px;color:#38d2ff;font-weight:600;">{escape_html(reg.get("domain"))}</td></tr>
        <tr><td style="padding:8px 14px;color:#94a3b8;">Participants</td><td style="padding:8px 14px;color:#f8fafc;">{escape_html(reg.get("participantCount"))} ({members})</td></tr>
        <tr><td style="padding:8px 14px;color:#94a3b8;">Registration Fee</td><td style="padding:8px 14px;color:#ffd60a;font-weight:700;">₹{escape_html(reg.get("registrationFee"))}</td></tr>
        <tr><td style="padding:8px 14px;color:#94a3b8;">Transaction Ref</td><td style="padding:8px 14px;color:#f8fafc;font-family:monospace;">{escape_html(reg.get("transactionId"))}</td></tr>
        <tr><td style="padding:8px 14px;color:#94a3b8;">Payment Status</td><td style="padding:8px 14px;color:#fbbf24;font-weight:700;">{escape_html(reg.get("paymentStatus"))}</td></tr>
        <tr><td style="padding:8px 14px;color:#94a3b8;">Venue</td><td style="padding:8px 14px;color:#cbd5e1;">{escape_html(EVENT_CONSTANTS["VENUE"])}</td></tr>
      </table>
      {btn_html}
      <p style="font-size:12px;color:#94a3b8;border-top:1px solid #162a5a;padding-top:12px;">
        Student Coordinators: B. Mahesh – 8341457479 | B. Pavan – 9347805071
      </p>
    </div>
    """


def _plain_text(reg: dict, is_organizer: bool) -> str:
    leader = reg.get("teamLeader") or {}
    second = reg.get("secondMember")
    lines = [
        f"{EVENT_CONSTANTS['EVENT_NAME']} — {EVENT_CONSTANTS['MAIN_TAGLINE']}",
        "NEW REGISTRATION NOTIFICATION" if is_organizer else "REGISTRATION CONFIRMATION",
        f"Registration ID: {reg.get('registrationId')}",
        f"Team Name: {reg.get('teamName')}",
        f"College: {reg.get('collegeName')} ({reg.get('collegeCategory')})",
        f"Department: {reg.get('department')} | Year: {reg.get('yearOfStudy')}",
        f"Domain: {reg.get('domain')}",
        f"Leader: {leader.get('fullName')} | {leader.get('email')} | {leader.get('mobile')}",
        (
            f"Second Member: {second.get('fullName')} | {second.get('email')} | {second.get('mobile')}"
            if reg.get("hasSecondMember") and second
            else "Second Member: None (Individual)"
        ),
        f"Participants: {reg.get('participantCount')} | Fee: ₹{reg.get('registrationFee')}",
        f"Transaction ID: {reg.get('transactionId')} | Status: {reg.get('paymentStatus')}",
    ]
    return "\n".join(lines)


def _send_via_provider(provider: str, env: dict, to: str, subject: str, html: str, text: str) -> str:
    if provider == "resend":
        resp = requests.post(
            "https://api.resend.com/emails",
            headers={
                "Authorization": f"Bearer {env['resend_api_key']}",
                "Content-Type": "application/json",
            },
            json={
                "from": f"{env['smtp_from_name']} <{env['smtp_from_email']}>",
                "to": [to],
                "subject": subject,
                "html": html,
                "text": text,
            },
            timeout=15,
        )
        if not resp.ok:
            raise RuntimeError(f"Resend HTTP {resp.status_code}: {resp.text[:240]}")
        return str(resp.json().get("id", ""))

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = f"{env['smtp_from_name']} <{env['smtp_from_email'] or env['smtp_user']}>"
    msg["To"] = to
    msg.set_content(text)
    msg.add_alternative(html, subtype="html")

    if env["smtp_secure"]:
        ctx = ssl.create_default_context()
        with smtplib.SMTP_SSL(env["smtp_host"], env["smtp_port"], context=ctx, timeout=12) as server:
            server.login(env["smtp_user"], env["smtp_pass"])
            server.send_message(msg)
    else:
        with smtplib.SMTP(env["smtp_host"], env["smtp_port"], timeout=12) as server:
            server.ehlo()
            server.starttls(context=ssl.create_default_context())
            server.login(env["smtp_user"], env["smtp_pass"])
            server.send_message(msg)
    return ""


def _send_with_retry(
    db: DatabaseClient,
    registration: dict,
    recipient_type: str,
    to: str,
    subject: str,
    html: str,
    text: str,
    env: dict,
    max_attempts: int = 2,
) -> dict:
    provider = _active_provider(env)
    now = utc_now_iso()
    log_id = new_id()
    status = "Skipped" if provider == "unconfigured" else "Pending"
    initial_err = (
        "Email service credentials (SMTP_* or RESEND_API_KEY) are not configured on the server."
        if provider == "unconfigured"
        else ""
    )

    db.execute(
        """
        INSERT INTO email_notifications
        (id, registration_pk, registration_id, recipient_type, recipient_email, subject, provider,
         status, attempts, message_id, last_error, sent_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            log_id,
            registration["id"],
            registration["registrationId"],
            recipient_type,
            to.lower(),
            subject,
            provider,
            status,
            0,
            "",
            initial_err,
            None,
            now,
            now,
        ),
    )

    if provider == "unconfigured":
        return {"status": "Skipped", "error": initial_err, "logId": log_id}

    last_err = ""
    for attempt in range(1, max_attempts + 1):
        try:
            msg_id = _send_via_provider(provider, env, to, subject, html, text)
            sent_at = utc_now_iso()
            db.execute(
                """
                UPDATE email_notifications
                SET status = ?, attempts = ?, message_id = ?, sent_at = ?, last_error = ?, updated_at = ?
                WHERE id = ?
                """,
                ("Sent", attempt, msg_id, sent_at, "", sent_at, log_id),
            )
            return {"status": "Sent", "messageId": msg_id, "logId": log_id}
        except Exception as err:
            last_err = str(err)[:500]
            logger.warning("Email send attempt %d failed (%s): %s", attempt, to, last_err)
            db.execute(
                "UPDATE email_notifications SET attempts = ?, last_error = ?, updated_at = ? WHERE id = ?",
                (attempt, last_err, utc_now_iso(), log_id),
            )
            if attempt < max_attempts:
                time.sleep(0.4 * attempt)

    db.execute(
        "UPDATE email_notifications SET status = ?, last_error = ?, updated_at = ? WHERE id = ?",
        ("Failed", last_err, utc_now_iso(), log_id),
    )
    return {"status": "Failed", "error": last_err, "logId": log_id}


def send_registration_emails(
    db: DatabaseClient,
    registration: dict,
    verify_url: str = "",
    organizer_email_override: str = "",
) -> dict:
    """NEVER raises — failures are audited so registration data is never lost."""
    env = get_env()
    org_to = (
        organizer_email_override
        or env["organizer_notification_email"]
        or EVENT_CONSTANTS["ORGANIZER_EMAIL_DEFAULT"]
    ).strip()

    org_result = _send_with_retry(
        db=db,
        registration=registration,
        recipient_type="organizer",
        to=org_to,
        subject=f"New MIC STORM 2027 Registration – {registration['registrationId']}",
        html=_organizer_html(registration),
        text=_plain_text(registration, True),
        env=env,
    )
    leader_result = _send_with_retry(
        db=db,
        registration=registration,
        recipient_type="leader",
        to=registration["teamLeader"]["email"],
        subject=f"MIC STORM 2027 Application Received – {registration['registrationId']}",
        html=_leader_html(registration, verify_url),
        text=_plain_text(registration, False),
        env=env,
    )

    now = utc_now_iso()
    db.execute(
        """
        UPDATE registrations
        SET email_org_status = ?, email_org_sent_at = ?, email_org_last_error = ?,
            email_leader_status = ?, email_leader_sent_at = ?, email_leader_last_error = ?,
            updated_at = ?
        WHERE id = ?
        """,
        (
            org_result["status"],
            now if org_result["status"] == "Sent" else None,
            org_result.get("error", ""),
            leader_result["status"],
            now if leader_result["status"] == "Sent" else None,
            leader_result.get("error", ""),
            now,
            registration["id"],
        ),
    )
    return {"organizer": org_result, "leader": leader_result}


def send_payment_status_update_email(
    db: DatabaseClient, registration: dict, new_status: str, reason: str = ""
) -> dict:
    env = get_env()
    color = "#22c55e" if new_status == "Verified" else "#ef4444"
    reason_html = (
        f'<p style="background:#07122e;padding:12px;border-radius:8px;color:#fca5a5;"><strong>Note:</strong> {escape_html(reason)}</p>'
        if reason
        else ""
    )
    html = f"""
    <div style="font-family:Inter,Arial,sans-serif;background:#040b1f;color:#f8fafc;padding:28px;border-radius:12px;max-width:600px;margin:0 auto;border:1px solid #0e2d68;">
      <h2 style="margin:0 0 8px;color:#ffffff;">Payment Status Updated</h2>
      <p style="color:#38d2ff;font-family:monospace;margin:0 0 16px;">{escape_html(registration.get("registrationId"))} — {escape_html(registration.get("teamName"))}</p>
      <p style="font-size:15px;">Your payment status is now: <strong style="color:{color};">{escape_html(new_status)}</strong></p>
      {reason_html}
      <p style="font-size:13px;color:#94a3b8;margin-top:20px;">For assistance, contact B. Mahesh (8341457479) or B. Pavan (9347805071).</p>
    </div>
    """
    return _send_with_retry(
        db=db,
        registration=registration,
        recipient_type="payment_update",
        to=registration["teamLeader"]["email"],
        subject=f"MIC STORM 2027 Payment {new_status} – {registration['registrationId']}",
        html=html,
        text=f"MIC STORM 2027 ({registration['registrationId']}) - Payment status updated to {new_status}.{f' Reason: {reason}' if reason else ''}",
        env=env,
    )
