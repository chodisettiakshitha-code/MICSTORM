import sys

from backend.config.database import get_db
from backend.config.settings import get_env
from backend.models.helpers import new_id, utc_now_iso
from backend.utils.security import hash_password


def seed_admin() -> None:
    env = get_env()
    name = env["admin_default_name"]
    email = env["admin_default_email"]
    password = env["admin_default_password"]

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
    now = utc_now_iso()
    password_hash = hash_password(password)
    existing = db.fetch_one("SELECT id FROM admin_users WHERE email = ?", (email,))
    if existing:
        db.execute(
            """
            UPDATE admin_users
            SET name = ?, password_hash = ?, role = 'super_admin', is_active = 1, updated_at = ?
            WHERE id = ?
            """,
            (name, password_hash, now, existing["id"]),
        )
        print(f"Updated existing super_admin account ({db.dialect}): {email}")
    else:
        db.execute(
            """
            INSERT INTO admin_users (id, name, email, password_hash, role, is_active, last_login_at, created_at, updated_at)
            VALUES (?, ?, ?, ?, 'super_admin', 1, NULL, ?, ?)
            """,
            (new_id(), name, email, password_hash, now, now),
        )
        print(f"Created super_admin account ({db.dialect}): {email}")


if __name__ == "__main__":
    seed_admin()
