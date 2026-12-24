import logging
import re
import secrets
from pathlib import Path

from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS
from werkzeug.exceptions import HTTPException, RequestEntityTooLarge

from backend.config.database import (
    DatabaseError,
    UniqueConstraintError,
    init_db,
    reset_db_cache,
)
from backend.config.settings import ROOT_DIR, get_env, missing_production_secrets
from backend.models.helpers import new_id, utc_now_iso
from backend.routes.admin_auth_routes import admin_auth_bp
from backend.routes.admin_routes import admin_bp
from backend.routes.public_routes import public_bp
from backend.utils.security import hash_password, verify_password

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("micstorm.app")


def _auto_init_database_and_admin() -> None:
    """Create SQLite/Postgres tables automatically and sync the single authorized admin account."""
    env = get_env()
    try:
        db = init_db()
        admin_email = env["admin_default_email"]
        if not admin_email:
            return

        # Enforce single authorized admin: disable any other admin accounts in DB
        db.execute(
            "UPDATE admin_users SET is_active = 0 WHERE LOWER(email) != ?",
            (admin_email,),
        )

        # Prefer pre-hashed bcrypt password from ADMIN_PASSWORD_HASH; otherwise hash ADMIN_DEFAULT_PASSWORD
        pw_hash_env = env["admin_password_hash"]
        pw_plain = env["admin_default_password"]
        if pw_hash_env and pw_hash_env.startswith(("$2a$", "$2b$", "$2y$")):
            desired_hash = pw_hash_env
            hash_needs_sync = True
        elif pw_plain and len(pw_plain) >= 8:
            desired_hash = None
            hash_needs_sync = True
        else:
            logger.warning(
                "Admin email '%s' is set, but neither ADMIN_PASSWORD_HASH nor ADMIN_DEFAULT_PASSWORD (>= 8 chars) is configured.",
                admin_email,
            )
            return

        existing = db.fetch_one(
            "SELECT id, password_hash FROM admin_users WHERE LOWER(email) = ?",
            (admin_email,),
        )
        now = utc_now_iso()
        if existing:
            needs_update = False
            final_hash = existing.get("password_hash") or ""
            if pw_hash_env and desired_hash and final_hash != desired_hash:
                final_hash = desired_hash
                needs_update = True
            elif not pw_hash_env and pw_plain and not verify_password(pw_plain, final_hash):
                final_hash = hash_password(pw_plain)
                needs_update = True
            if needs_update:
                db.execute(
                    """
                    UPDATE admin_users
                    SET name = ?, password_hash = ?, role = 'super_admin', is_active = 1, updated_at = ?
                    WHERE id = ?
                    """,
                    (env["admin_default_name"], final_hash, now, existing["id"]),
                )
                logger.info("Synced bcrypt password hash for single authorized admin '%s'.", admin_email)
            else:
                db.execute(
                    "UPDATE admin_users SET is_active = 1, role = 'super_admin' WHERE id = ?",
                    (existing["id"],),
                )
        elif hash_needs_sync:
            final_hash = desired_hash if desired_hash else hash_password(pw_plain)
            db.execute(
                """
                INSERT INTO admin_users (id, name, email, password_hash, role, is_active, last_login_at, created_at, updated_at)
                VALUES (?, ?, ?, ?, 'super_admin', 1, NULL, ?, ?)
                """,
                (
                    new_id(),
                    env["admin_default_name"],
                    admin_email,
                    final_hash,
                    now,
                    now,
                ),
            )
            logger.info("Seeded single authorized super_admin '%s' from environment.", admin_email)
    except Exception as err:
        logger.warning("Database startup initialization warning: %s", err)


def create_app() -> Flask:
    app = Flask(__name__)
    env = get_env()

    # Cap total request size at 4.2 MB (comfortably under Vercel's 4.5 MB limit)
    app.config["MAX_CONTENT_LENGTH"] = int(4.2 * 1024 * 1024)
    app.config["JSON_SORT_KEYS"] = False

    missing = missing_production_secrets()
    if missing:
        logger.warning(
            "Missing required production environment variables: %s", ", ".join(missing)
        )

    allowed_origins: list = list(env["cors_origins"])
    allowed_origins.append(re.compile(r"^https://[a-z0-9-]+\.vercel\.app$", re.I))
    if not env["is_production"]:
        allowed_origins.append(re.compile(r"^http://localhost:\d+$"))

    CORS(
        app,
        resources={r"/api/*": {"origins": allowed_origins}},
        supports_credentials=True,
        allow_headers=["Content-Type", "Authorization"],
        methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    )

    _auto_init_database_and_admin()

    @app.after_request
    def set_security_headers(response):
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        return response

    # Register blueprints
    app.register_blueprint(public_bp)
    app.register_blueprint(admin_auth_bp)
    app.register_blueprint(admin_bp)

    client_dist = Path(ROOT_DIR) / "client" / "dist"

    @app.get("/favicon.ico")
    def favicon():
        ico_path = client_dist / "favicon.ico"
        if ico_path.is_file():
            return send_from_directory(client_dist, "favicon.ico")
        return ("", 204)

    @app.route("/", defaults={"path": ""})
    @app.route("/<path:path>")
    def serve_frontend(path: str):
        if path == "api" or path.startswith("api/"):
            return jsonify({"success": False, "message": "API endpoint not found."}), 404

        if client_dist.is_dir() and (client_dist / "index.html").is_file():
            target = client_dist / path
            if path and target.is_file():
                return send_from_directory(client_dist, path)
            return send_from_directory(client_dist, "index.html")

        return jsonify(
            {
                "success": True,
                "service": "MIC STORM 2027 API (Python Flask)",
                "health": "/api/health",
                "config": "/api/config",
                "frontend": env["app_base_url"],
            }
        )

    @app.errorhandler(DatabaseError)
    def handle_db_error(err: DatabaseError):
        reset_db_cache()
        return (
            jsonify({"success": False, "code": err.code, "message": err.message}),
            err.status_code,
        )

    @app.errorhandler(UniqueConstraintError)
    def handle_unique_error(err: UniqueConstraintError):
        if "transaction_id" in str(err).lower():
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
                    "message": "Duplicate record detected.",
                }
            ),
            409,
        )

    @app.errorhandler(RequestEntityTooLarge)
    def handle_file_too_large(_err):
        return (
            jsonify(
                {
                    "success": False,
                    "code": "PAYLOAD_TOO_LARGE",
                    "message": "Uploaded file exceeds the maximum allowed size (3 MB screenshot limit).",
                }
            ),
            413,
        )

    @app.errorhandler(404)
    def handle_not_found(_err):
        if request.path.startswith("/api/"):
            return jsonify({"success": False, "message": "API endpoint not found."}), 404
        if client_dist.is_dir() and (client_dist / "index.html").is_file():
            return send_from_directory(client_dist, "index.html")
        return jsonify({"success": False, "message": "Resource not found."}), 404

    @app.errorhandler(HTTPException)
    def handle_http_exception(err: HTTPException):
        return (
            jsonify({"success": False, "message": err.description or err.name}),
            err.code or 500,
        )

    @app.errorhandler(Exception)
    def handle_unexpected(err: Exception):
        err_ref = secrets.token_hex(4).upper()
        logger.exception("Unhandled server error [Ref:%s]: %s", err_ref, err)
        err_type = type(err).__name__
        return (
            jsonify(
                {
                    "success": False,
                    "code": "INTERNAL_ERROR",
                    "errorRef": err_ref,
                    "message": (
                        f"Server error ({err_type}, Ref: {err_ref}). Check Vercel Runtime Logs for details."
                        if env["is_production"]
                        else f"{err_type}: {err} (Ref: {err_ref})"
                    ),
                }
            ),
            500,
        )

    return app


app = create_app()
