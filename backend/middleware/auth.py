from functools import wraps
import jwt
from flask import g, jsonify, request

from backend.config.database import get_db
from backend.utils.security import verify_admin_token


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
        if not admin_id:
            return jsonify({"success": False, "message": "Invalid admin token subject."}), 401

        db = get_db()
        admin = db.fetch_one(
            "SELECT id, name, email, role, is_active FROM admin_users WHERE id = ?",
            (admin_id,),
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
