import os
import sys

from backend.config.database import get_db
from backend.config.settings import get_env
from backend.models.collections import utc_now
from backend.utils.security import hash_password


def seed_admin() -> None:
    # Load .env via settings module
    get_env()
    name = os.getenv("ADMIN_DEFAULT_NAME", "MIC STORM Super Admin").strip()
    email = os.getenv("ADMIN_DEFAULT_EMAIL", "").strip().lower()
    password = os.getenv("ADMIN_DEFAULT_PASSWORD", "")

    if not email or not password:
        print(
            "ERROR: Set ADMIN_DEFAULT_EMAIL and ADMIN_DEFAULT_PASSWORD in .env before running seed_admin.",
            file=sys.stderr,
        )
        sys.exit(1)
    if len(password) < 10:
        print("ERROR: ADMIN_DEFAULT_PASSWORD must be at least 10 characters long.", file=sys.stderr)
        sys.exit(1)

    db = get_db()
    now = utc_now()
    password_hash = hash_password(password)
    existing = db["admin_users"].find_one({"email": email})
    if existing:
        db["admin_users"].update_one(
            {"_id": existing["_id"]},
            {
                "$set": {
                    "name": name,
                    "passwordHash": password_hash,
                    "role": "super_admin",
                    "isActive": True,
                    "updatedAt": now,
                }
            },
        )
        print(f"Updated existing super_admin account: {email}")
    else:
        db["admin_users"].insert_one(
            {
                "name": name,
                "email": email,
                "passwordHash": password_hash,
                "role": "super_admin",
                "isActive": True,
                "lastLoginAt": None,
                "createdAt": now,
                "updatedAt": now,
            }
        )
        print(f"Created super_admin account: {email}")


if __name__ == "__main__":
    seed_admin()
