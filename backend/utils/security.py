import hashlib
import hmac
import html
import re
import secrets
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt

from backend.config.settings import get_env

BCRYPT_ROUNDS = 12


def hash_password(password: str) -> str:
    hashed = bcrypt.hashpw(str(password).encode("utf-8"), bcrypt.gensalt(rounds=BCRYPT_ROUNDS))
    return hashed.decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    if not password or not password_hash:
        return False
    try:
        return bcrypt.checkpw(str(password).encode("utf-8"), str(password_hash).encode("utf-8"))
    except ValueError:
        return False


def sign_admin_token(admin: dict) -> str:
    secret = get_env()["jwt_secret"]
    if not secret:
        raise RuntimeError("JWT_SECRET is not configured on the server.")
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(admin["_id"]),
        "email": admin["email"],
        "role": admin["role"],
        "name": admin["name"],
        "iss": "micstorm-2027",
        "aud": "micstorm-admin",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(hours=12)).timestamp()),
    }
    return jwt.encode(payload, secret, algorithm="HS256")


def verify_admin_token(token: str) -> dict:
    secret = get_env()["jwt_secret"]
    if not secret:
        raise RuntimeError("JWT_SECRET is not configured on the server.")
    return jwt.decode(
        token,
        secret,
        algorithms=["HS256"],
        issuer="micstorm-2027",
        audience="micstorm-admin",
    )


def generate_qr_token(registration_id: str) -> str:
    secret = get_env()["qr_token_secret"] or "fallback-ephemeral-do-not-use-prod"
    nonce = secrets.token_hex(16)
    signature = hmac.new(
        secret.encode("utf-8"),
        f"{registration_id}:{nonce}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()[:32]
    # Opaque URL-safe token containing zero PII
    return f"{nonce}{signature}"


def hash_qr_token(token: str) -> str:
    return hashlib.sha256(str(token).encode("utf-8")).hexdigest()


def safe_compare(a: str, b: str) -> bool:
    return hmac.compare_digest(str(a or ""), str(b or ""))


def sanitize_text(value: object, max_len: int = 200) -> str:
    if value is None:
        return ""
    cleaned = re.sub(r"[\x00-\x1f\x7f]", "", str(value))
    cleaned = cleaned.replace("<", "").replace(">", "").strip()
    return cleaned[:max_len]


def escape_html(value: object) -> str:
    return html.escape(str(value if value is not None else ""), quote=True)


def escape_csv_cell(value: object) -> str:
    text = str(value if value is not None else "").replace("\r\n", " ").replace("\n", " ")
    # Neutralize CSV/Excel formula injection
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        text = f"'{text}"
    if "," in text or '"' in text:
        return f'"{text.replace(chr(34), chr(34) * 2)}"'
    return text


def escape_regex(text: str) -> str:
    return re.escape(str(text or ""))
