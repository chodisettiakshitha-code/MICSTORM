import logging
from flask import Blueprint, g, jsonify, make_response, request

from backend.config.database import get_db
from backend.config.settings import get_env
from backend.middleware.auth import require_admin_auth
from backend.models.helpers import new_id, utc_now_iso
from backend.utils.rate_limit import rate_limit
from backend.utils.security import hash_password, safe_compare, sign_admin_token, verify_password
from backend.utils.validation import EMAIL_RX

logger = logging.getLogger("micstorm.auth")
admin_auth_bp = Blueprint("admin_auth", __name__, url_prefix="/api/admin")


def _set_auth_cookie(resp, token: str) -> None:
    is_prod = get_env()["is_production"]
    resp.set_cookie(
        "micstorm_admin_token",
        token,
        httponly=True,
        secure=is_prod,
        samesite="Lax",
        max_age=12 * 60 * 60,
        path="/",
    )


def _sync_env_admin(db, env: dict) -> dict | None:
    """Ensure the single authorized admin from Vercel env vars exists in DB with a bcrypt hash."""
    email = env["admin_default_email"]
    if not email:
        return None

    db.execute("UPDATE admin_users SET is_active = 0 WHERE LOWER(email) != ?", (email,))
    admin = db.fetch_one("SELECT * FROM admin_users WHERE LOWER(email) = ?", (email,))

    pw_hash_env = env["admin_password_hash"]
    pw_plain = env["admin_default_password"]
    now = utc_now_iso()

    if pw_hash_env and pw_hash_env.startswith(("$2a$", "$2b$", "$2y$")):
        if not admin:
            aid = new_id()
            db.execute(
                """
                INSERT INTO admin_users (id, name, email, password_hash, role, is_active, last_login_at, created_at, updated_at)
                VALUES (?, ?, ?, ?, 'super_admin', 1, NULL, ?, ?)
                """,
                (aid, env["admin_default_name"], email, pw_hash_env, now, now),
            )
            admin = db.fetch_one("SELECT * FROM admin_users WHERE id = ?", (aid,))
        elif admin.get("password_hash") != pw_hash_env or not admin.get("is_active"):
            db.execute(
                "UPDATE admin_users SET password_hash = ?, is_active = 1, role = 'super_admin', updated_at = ? WHERE id = ?",
                (pw_hash_env, now, admin["id"]),
            )
            admin = db.fetch_one("SELECT * FROM admin_users WHERE id = ?", (admin["id"],))
        return admin

    if pw_plain and len(pw_plain) >= 6:
        if not admin:
            aid = new_id()
            db.execute(
                """
                INSERT INTO admin_users (id, name, email, password_hash, role, is_active, last_login_at, created_at, updated_at)
                VALUES (?, ?, ?, ?, 'super_admin', 1, NULL, ?, ?)
                """,
                (aid, env["admin_default_name"], email, hash_password(pw_plain), now, now),
            )
            admin = db.fetch_one("SELECT * FROM admin_users WHERE id = ?", (aid,))
        elif not verify_password(pw_plain, admin.get("password_hash", "")) or not admin.get("is_active"):
            db.execute(
                "UPDATE admin_users SET password_hash = ?, is_active = 1, role = 'super_admin', updated_at = ? WHERE id = ?",
                (hash_password(pw_plain), now, admin["id"]),
            )
            admin = db.fetch_one("SELECT * FROM admin_users WHERE id = ?", (admin["id"],))
        return admin

    return admin


@admin_auth_bp.post("/login")
@rate_limit(
    "admin_login",
    max_requests=12,
    window_seconds=900,
    message="Too many login attempts. Please wait 15 minutes before trying again.",
)
def login():
    body = request.get_json(silent=True) or {}
    email = str(body.get("email") or "").strip().lower()
    password = str(body.get("password") or "")

    if not EMAIL_RX.match(email) or len(password) < 6:
        return jsonify({"success": False, "message": "Valid email and password are required."}), 400

    env = get_env()
    if not env["jwt_secret"]:
        logger.error("Admin login failed: JWT_SECRET environment variable is missing in production.")
        return (
            jsonify(
                {
                    "success": False,
                    "code": "JWT_SECRET_MISSING",
                    "message": "Server authentication secret (JWT_SECRET) is not configured in Vercel Environment Variables.",
                }
            ),
            503,
        )

    if not env["admin_default_email"]:
        logger.warning("Admin login attempted but ADMIN_EMAIL / ADMIN_DEFAULT_EMAIL is not configured.")

    # Enforce single authorized admin account (generic 401 prevents account enumeration)
    if env["admin_default_email"] and not safe_compare(email, env["admin_default_email"]):
        logger.warning("Blocked unauthorized admin login attempt for email '%s'.", email)
        return jsonify({"success": False, "message": "Invalid email or password."}), 401

    db = get_db()
    admin = _sync_env_admin(db, env) if env["admin_default_email"] else db.fetch_one(
        "SELECT * FROM admin_users WHERE LOWER(email) = ?", (email,)
    )

    if not admin or not admin.get("is_active"):
        return jsonify({"success": False, "message": "Invalid email or password."}), 401

    if not verify_password(password, admin.get("password_hash", "")):
        return jsonify({"success": False, "message": "Invalid email or password."}), 401

    now = utc_now_iso()
    db.execute(
        "UPDATE admin_users SET last_login_at = ?, updated_at = ? WHERE id = ?",
        (now, now, admin["id"]),
    )

    try:
        token = sign_admin_token(
            {"_id": admin["id"], "email": admin["email"], "role": admin["role"], "name": admin["name"]}
        )
    except RuntimeError as jwt_err:
        logger.error("JWT signing error: %s", jwt_err)
        return (
            jsonify(
                {
                    "success": False,
                    "code": "AUTH_CONFIG_ERROR",
                    "message": str(jwt_err),
                }
            ),
            503,
        )

    resp = make_response(
        jsonify(
            {
                "success": True,
                "token": token,
                "admin": {
                    "id": admin["id"],
                    "name": admin["name"],
                    "email": admin["email"],
                    "role": admin["role"],
                    "lastLoginAt": now,
                },
            }
        )
    )
    _set_auth_cookie(resp, token)
    return resp


@admin_auth_bp.post("/logout")
def logout():
    is_prod = get_env()["is_production"]
    resp = make_response(jsonify({"success": True, "message": "Signed out successfully."}))
    resp.set_cookie(
        "micstorm_admin_token",
        "",
        httponly=True,
        secure=is_prod,
        samesite="Lax",
        max_age=0,
        path="/",
    )
    return resp


@admin_auth_bp.get("/me")
@require_admin_auth
def me():
    return jsonify({"success": True, "admin": g.admin})


@admin_auth_bp.post("/bootstrap")
@rate_limit(
    "admin_bootstrap",
    max_requests=5,
    window_seconds=900,
    message="Too many bootstrap attempts.",
)
def bootstrap():
    setup_key = get_env()["admin_setup_key"]
    body = request.get_json(silent=True) or {}
    provided_key = str(body.get("setupKey") or "")

    if not setup_key or not safe_compare(provided_key, setup_key):
        return jsonify({"success": False, "message": "Bootstrap disabled or invalid setup key."}), 403

    db = get_db()
    row = db.fetch_one("SELECT COUNT(*) AS cnt FROM admin_users")
    if row and int(row["cnt"]) > 0:
        return (
            jsonify(
                {
                    "success": False,
                    "message": "An admin account already exists. Use the login endpoint.",
                }
            ),
            409,
        )

    name = str(body.get("name") or "").strip()
    email = str(body.get("email") or "").strip().lower()
    password = str(body.get("password") or "")
    if not name or not EMAIL_RX.match(email) or len(password) < 10:
        return (
            jsonify(
                {
                    "success": False,
                    "message": "Name, valid email, and password (min 10 chars) are required.",
                }
            ),
            400,
        )

    admin_id = new_id()
    now = utc_now_iso()
    db.execute(
        """
        INSERT INTO admin_users (id, name, email, password_hash, role, is_active, last_login_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 1, NULL, ?, ?)
        """,
        (admin_id, name, email, hash_password(password), "super_admin", now, now),
    )
    return (
        jsonify(
            {
                "success": True,
                "message": "Super admin account created.",
                "admin": {"id": admin_id, "name": name, "email": email, "role": "super_admin"},
            }
        ),
        201,
    )
