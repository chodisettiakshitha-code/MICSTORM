from functools import wraps
import jwt
from flask import g, jsonify, request

from backend.config.database import get_db
from backend.config.settings import get_env
from backend.utils.security import safe_compare, verify_admin_token


def extract_token() -> str | None:
    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        return auth_header[7:].strip()
    cookie_token = request.cookies.get("micstorm_admin_token")
    if cookie_token:
        return cookie_token
    return None


def require_admin_auth(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        token = extract_token()
        if not token:
            return (
                jsonify(
                    {
                        "success": False,
                        "message": "Authentication required. Please sign in to the Admin Dashboard.",
                    }
                ),
                401,
            )
        try:
            payload = verify_admin_token(token)
        except jwt.PyJWTError:
            return (
                jsonify(
                    {
                        "success": False,
                        "message": "Invalid or expired admin session. Please sign in again.",
                    }
                ),
                401,
            )
        except RuntimeError as cfg_err:
            return jsonify({"success": False, "message": str(cfg_err)}), 503

        admin_id = str(payload.get("sub") or "").strip()
        token_email = str(payload.get("email") or "").strip().lower()
        if not admin_id:
            return jsonify({"success": False, "message": "Invalid admin token subject."}), 401

        allowed_email = get_env()["admin_default_email"]
        # Enforce single authorized admin email immediately when configured
        if allowed_email and not safe_compare(token_email, allowed_email):
            return (
                jsonify(
                    {
                        "success": False,
                        "message": "This account is not authorized to access the Admin Dashboard.",
                    }
                ),
                403,
            )

        db = get_db()
        admin = db.fetch_one(
            "SELECT id, name, email, role, is_active FROM admin_users WHERE id = ?",
            (admin_id,),
        )
        # Serverless cold-start safety: if a fresh container seeded the same authorized email with a new ID,
        # resolve by email (only when strictly matching ADMIN_EMAIL / ADMIN_DEFAULT_EMAIL!)
        if not admin and allowed_email and safe_compare(token_email, allowed_email):
            admin = db.fetch_one(
                "SELECT id, name, email, role, is_active FROM admin_users WHERE LOWER(email) = ?",
                (allowed_email,),
            )

        if not admin or not admin.get("is_active"):
            return (
                jsonify(
                    {
                        "success": False,
                        "message": "Admin account is inactive or no longer exists.",
                    }
                ),
                401,
            )

        if allowed_email and not safe_compare(str(admin["email"]).lower(), allowed_email):
            return (
                jsonify(
                    {
                        "success": False,
                        "message": "This account is not authorized to access the Admin Dashboard.",
                    }
                ),
                403,
            )

        g.admin = {
            "id": admin["id"],
            "name": admin["name"],
            "email": admin["email"],
            "role": admin["role"],
        }
        return fn(*args, **kwargs)

    return wrapper


def require_roles(*allowed_roles: str):
    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            admin = getattr(g, "admin", None)
            if not admin:
                return jsonify({"success": False, "message": "Authentication required."}), 401
            if admin.get("role") not in allowed_roles:
                return (
                    jsonify(
                        {
                            "success": False,
                            "message": "Insufficient permissions for this action.",
                        }
                    ),
                    403,
                )
            return fn(*args, **kwargs)

        return wrapper

    return decorator
