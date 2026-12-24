import os
from pathlib import Path
from dotenv import load_dotenv

# Load root .env if present (no-op on Vercel where env vars are injected)
ROOT_DIR = Path(__file__).resolve().parents[2]
load_dotenv(ROOT_DIR / ".env")
load_dotenv()

IS_PRODUCTION = (
    os.getenv("NODE_ENV", "").lower() == "production"
    or os.getenv("FLASK_ENV", "").lower() == "production"
    or bool(os.getenv("VERCEL"))
)

EVENT_CONSTANTS = {
    "EVENT_NAME": "MIC STORM 2027",
    "MAIN_TAGLINE": "CREATE WITHOUT LIMITS",
    "SECONDARY_TAGLINE": "THINK • BUILD • TRANSFORM",
    "COLLEGE": "MIC College of Technology",
    "PARTNER": "DEVNOVATE",
    "VENUE": "MIC College of Technology, Kanchikacherla, NTR District, Andhra Pradesh – 521180",
    "VENUE_MAP_URL": "https://maps.app.goo.gl/hbd56yYG1p7coHQE9",
    "REGISTRATION_DEADLINE_ISO": "2027-01-20T23:59:59+05:30",
    "REGISTRATION_DEADLINE_LABEL": "January 20, 2027",
    "EVENT_DATE_LABEL": "Announcing Soon",
    "EVENT_TIMING": "9:00 AM – 4:00 PM",
    "DURATION_HOURS": 6,
    "MAX_TEAM_SIZE": 2,
    "FEE_PER_PERSON": 200,
    "CURRENCY": "INR",
    "OUTSIDERS_ALLOWED": True,
    "DOMAINS": ["AI / ML", "Cybersecurity", "Blockchain", "Emerging Technologies"],
    "COORDINATORS": [
        {"name": "B. Mahesh", "phone": "8341457479"},
        {"name": "B. Pavan", "phone": "9347805071"},
    ],
    "ORGANIZER_EMAIL_DEFAULT": "chodisettiakshitha@gmail.com",
}

DEFAULT_UPI_INSTRUCTIONS = (
    "Scan the official QR code or pay using the configured UPI ID. Enter the exact calculated fee "
    "(₹200 for 1 participant, ₹400 for 2 participants). After completing payment, copy your 12-digit "
    "UPI UTR / Reference ID and upload a clear payment screenshot."
)


def _as_bool(value: str | None, default: bool = False) -> bool:
    if value is None or str(value).strip() == "":
        return default
    return str(value).strip().lower() in {"1", "true", "yes", "on"}


def _as_int(value: str | None, default: int) -> int:
    if value is None:
        return default
    text = str(value).strip()
    if not text:
        return default
    try:
        return int(text)
    except ValueError:
        return default


def _default_sqlite_path() -> str:
    # Vercel project root is read-only; /tmp is writable across warm invocations
    if os.getenv("VERCEL"):
        return "/tmp/micstorm2027.db"
    return str(ROOT_DIR / "backend" / "data" / "micstorm2027.db")


def get_env() -> dict:
    vercel_url = os.getenv("VERCEL_URL", "").strip()
    default_base = f"https://{vercel_url}" if vercel_url else "http://localhost:5174"
    raw_origins = os.getenv(
        "CORS_ORIGINS", "http://localhost:5174,http://localhost:5173,http://localhost:3000"
    )
    cors_origins = [o.strip() for o in raw_origins.split(",") if o.strip()]

    jwt_secret = os.getenv("JWT_SECRET", "").strip()
    qr_secret = os.getenv("QR_TOKEN_SECRET", "").strip()

    # Never fall back to hardcoded secrets in production
    if not IS_PRODUCTION:
        if not jwt_secret:
            jwt_secret = "dev-only-jwt-secret-change-in-production-32chars"
        if not qr_secret:
            qr_secret = "dev-only-qr-secret-change-in-production-32chars"

    database_url = (
        os.getenv("DATABASE_URL", "").strip() or os.getenv("POSTGRES_URL", "").strip()
    )

    return {
        "env_name": os.getenv("FLASK_ENV") or os.getenv("NODE_ENV") or "development",
        "is_production": IS_PRODUCTION,
        "is_vercel": bool(os.getenv("VERCEL")),
        "port": _as_int(os.getenv("PORT"), 5000),
        "app_base_url": (os.getenv("APP_BASE_URL", "").strip() or default_base).rstrip("/"),
        "cors_origins": cors_origins,
        # Database: SQLite by default; optional Postgres (Vercel Postgres / Neon / Supabase)
        "sqlite_db_path": os.getenv("SQLITE_DB_PATH", "").strip() or _default_sqlite_path(),
        "database_url": database_url,
        "jwt_secret": jwt_secret,
        "qr_token_secret": qr_secret,
        "admin_default_name": os.getenv("ADMIN_DEFAULT_NAME", "MIC STORM Super Admin").strip(),
        # Support BOTH ADMIN_EMAIL / ADMIN_PASSWORD (Vercel) and ADMIN_DEFAULT_EMAIL / ADMIN_DEFAULT_PASSWORD
        "admin_default_email": (
            os.getenv("ADMIN_EMAIL", "").strip()
            or os.getenv("ADMIN_DEFAULT_EMAIL", "").strip()
        ).lower(),
        "admin_default_password": (
            os.getenv("ADMIN_PASSWORD", "")
            or os.getenv("ADMIN_DEFAULT_PASSWORD", "")
        ),
        "admin_password_hash": os.getenv("ADMIN_PASSWORD_HASH", "").strip(),
        "admin_setup_key": os.getenv("ADMIN_SETUP_KEY", "").strip(),
        "organizer_notification_email": (
            os.getenv("ORGANIZER_NOTIFICATION_EMAIL", "").strip()
            or EVENT_CONSTANTS["ORGANIZER_EMAIL_DEFAULT"]
        ),
        "email_provider": (os.getenv("EMAIL_PROVIDER", "smtp") or "smtp").strip().lower(),
        "smtp_host": os.getenv("SMTP_HOST", "").strip(),
        "smtp_port": _as_int(os.getenv("SMTP_PORT"), 465),
        "smtp_secure": _as_bool(os.getenv("SMTP_SECURE"), True),
        "smtp_user": os.getenv("SMTP_USER", "").strip(),
        "smtp_pass": os.getenv("SMTP_PASS", "").strip(),
        "smtp_from_name": os.getenv("SMTP_FROM_NAME", EVENT_CONSTANTS["EVENT_NAME"]).strip(),
        "smtp_from_email": (
            os.getenv("SMTP_FROM_EMAIL", "").strip() or os.getenv("SMTP_USER", "").strip()
        ),
        "resend_api_key": os.getenv("RESEND_API_KEY", "").strip(),
        "blob_token": os.getenv("BLOB_READ_WRITE_TOKEN", "").strip(),
        "cloudinary_cloud_name": os.getenv("CLOUDINARY_CLOUD_NAME", "").strip(),
        "cloudinary_api_key": os.getenv("CLOUDINARY_API_KEY", "").strip(),
        "cloudinary_api_secret": os.getenv("CLOUDINARY_API_SECRET", "").strip(),
        "allow_db_screenshot_fallback": _as_bool(
            os.getenv("ALLOW_DB_SCREENSHOT_FALLBACK"), True
        ),
        "payment_verification_provider": (
            os.getenv("PAYMENT_VERIFICATION_PROVIDER", "manual_upi") or "manual_upi"
        )
        .strip()
        .lower(),
        "razorpay_key_id": os.getenv("RAZORPAY_KEY_ID", "").strip(),
        "razorpay_key_secret": os.getenv("RAZORPAY_KEY_SECRET", "").strip(),
        "cashfree_client_id": os.getenv("CASHFREE_CLIENT_ID", "").strip(),
        "cashfree_client_secret": os.getenv("CASHFREE_CLIENT_SECRET", "").strip(),
        "cashfree_env": (os.getenv("CASHFREE_ENV", "production") or "production").strip().lower(),
        "default_upi_id": os.getenv("DEFAULT_UPI_ID", "").strip(),
        "default_upi_payee_name": (
            os.getenv("DEFAULT_UPI_PAYEE_NAME", EVENT_CONSTANTS["COLLEGE"]).strip()
        ),
    }


def missing_production_secrets() -> list[str]:
    env = get_env()
    missing = []
    if env["is_production"]:
        if not env["jwt_secret"] or len(env["jwt_secret"]) < 24:
            missing.append("JWT_SECRET")
        if not env["qr_token_secret"] or len(env["qr_token_secret"]) < 24:
            missing.append("QR_TOKEN_SECRET")
    return missing
