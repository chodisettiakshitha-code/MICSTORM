import logging
import re
import secrets
from pathlib import Path

from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS
from pymongo.errors import DuplicateKeyError, PyMongoError
from werkzeug.exceptions import HTTPException, RequestEntityTooLarge

from backend.config.database import DatabaseError, reset_db_cache
from backend.config.settings import ROOT_DIR, get_env, missing_production_secrets
from backend.routes.admin_auth_routes import admin_auth_bp
from backend.routes.admin_routes import admin_bp
from backend.routes.public_routes import public_bp

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("micstorm.app")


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
        # Keep unknown /api/* paths as clean JSON 404 errors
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

    # Structured error handlers
    @app.errorhandler(DatabaseError)
    def handle_db_error(err: DatabaseError):
        return (
            jsonify({"success": False, "code": err.code, "message": err.message}),
            err.status_code,
        )

    @app.errorhandler(DuplicateKeyError)
    def handle_duplicate_key(err: DuplicateKeyError):
        msg = str(err)
        if "transactionId" in msg:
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

    @app.errorhandler(PyMongoError)
    def handle_pymongo_error(err: PyMongoError):
        logger.error("Unhandled MongoDB error (%s): %s", type(err).__name__, err)
        reset_db_cache()
        return (
            jsonify(
                {
                    "success": False,
                    "code": "DB_ERROR",
                    "message": "A database connection error occurred. Please try again in a moment.",
                }
            ),
            503,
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
