import secrets
from pymongo.database import Database
from backend.models.collections import next_sequence


def generate_registration_id(db: Database) -> str:
    """Atomic, human-readable, collision-resistant ID: MS27-0001-A9F2."""
    seq = next_sequence(db, "registration_ms27")
    suffix = secrets.token_hex(2).upper()
    return f"MS27-{seq:04d}-{suffix}"
