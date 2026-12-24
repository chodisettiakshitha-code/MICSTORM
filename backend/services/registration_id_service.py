import secrets
from backend.config.database import DatabaseClient


def generate_registration_id(db: DatabaseClient) -> str:
    """Atomic, human-readable, collision-resistant ID: MS27-0001-A9F2."""
    seq = db.next_sequence("registration_ms27")
    suffix = secrets.token_hex(2).upper()
    return f"MS27-{seq:04d}-{suffix}"
