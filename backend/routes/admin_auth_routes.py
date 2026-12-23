from flask import Blueprint, g, jsonify, make_response, request

from backend.config.database import get_db
from backend.config.settings import get_env
from backend.middleware.auth import require_admin_auth
from backend.models.collections import iso_utc, utc_now
from backend.utils.rate_limit import rate_limit
from backend.utils.security import hash_password, safe_compare, sign_admin_token, verify_password
from backend.utils.validation import EMAIL_RX

admin_auth_bp = Blueprint("admin_auth", __name__, url_prefix="/api/admin")


def _set_auth_cookie(resp, token: str) -> None:
    is_prod = get_env()["is_production"]
    resp.set_cookie(
        "micstorm_admin_token",
        token,
        httponly=True,
        secure=is_prod,
        samesite="Strict" if is_prod else "Lax",
        max_age=12 * 60 * 60,
        path="/",
    )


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

    db = get_db()
    admin = db["admin_users"].find_one({"email": email})
    if not admin or not admin.get("isActive", True):
        return jsonify({"success": False, "message": "Invalid email or password."}), 401

    if not verify_password(password, admin.get("passwordHash", "")):
        return jsonify({"success": False, "message": "Invalid email or password."}), 401

    now = utc_now()
    db["admin_users"].update_one({"_id": admin["_id"]}, {"$set": {"lastLoginAt": now, "updatedAt": now}})

    token = sign_admin_token(admin)
    resp = make_response(
        jsonify(
            {
                "success": True,
                "token": token,
                "admin": {
                    "id": str(admin["_id"]),
                    "name": admin["name"],
                    "email": admin["email"],
                    "role": admin["role"],
                    "lastLoginAt": iso_utc(now),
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
        samesite="Strict" if is_prod else "Lax",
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
    if db["admin_users"].count_documents({}) > 0:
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

    now = utc_now()
    doc = {
        "name": name,
        "email": email,
        "passwordHash": hash_password(password),
        "role": "super_admin",
        "isActive": True,
        "lastLoginAt": None,
        "createdAt": now,
        "updatedAt": now,
    }
    res = db["admin_users"].insert_one(doc)
    return (
        jsonify(
            {
                "success": True,
                "message": "Super admin account created.",
                "admin": {"id": str(res.inserted_id), "name": name, "email": email, "role": "super_admin"},
            }
        ),
        201,
    )
