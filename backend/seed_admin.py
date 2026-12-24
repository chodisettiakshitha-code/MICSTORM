import sys

from backend.config.database import get_db
from backend.config.settings import get_env
from backend.models.helpers import new_id, utc_now_iso
from backend.utils.security import hash_password


def seed_admin() -> None:
    env = get_env()
    name = env["admin_default_name"]
    email = env["admin_default_email"]
    pw_hash_env = env["admin_password_hash"]
    password = env["admin_default_password"]

    if not email:
        print("ERROR: Set ADMIN_DEFAULT_EMAIL in .env before running seed_admin.", file=sys.stderr)
        sys.exit(1)

    if pw_hash_env and pw_hash_env.startswith(("$2a$", "$2b$", "$2y$")):
        password_hash = pw_hash_env
    elif password and len(password) >= 8:
        password_hash = hash_password(password)
    else:
        print(
            "ERROR: Set ADMIN_PASSWORD_HASH (bcrypt) or ADMIN_DEFAULT_PASSWORD (min 8 chars) in .env.",
            file=sys.stderr,
        )
        sys.exit(1)

    db = get_db()
    now = utc_now_iso()
    # Disable any other admin accounts so only this single email is authorized
    db.execute("UPDATE admin_users SET is_active = 0 WHERE LOWER(email) != ?", (email,))

    existing = db.fetch_one("SELECT id FROM admin_users WHERE LOWER(email) = ?", (email,))
    if existing:
        db.execute(
            """
            UPDATE admin_users
            SET name = ?, password_hash = ?, role = 'super_admin', is_active = 1, updated_at = ?
            WHERE id = ?
            """,
            (name, password_hash, now, existing["id"]),
        )
        print(f"Updated single authorized super_admin ({db.dialect}): {email}")
    else:
        db.execute(
            """
            INSERT INTO admin_users (id, name, email, password_hash, role, is_active, last_login_at, created_at, updated_at)
            VALUES (?, ?, ?, ?, 'super_admin', 1, NULL, ?, ?)
            """,
            (new_id(), name, email, password_hash, now, now),
        )
        print(f"Created single authorized super_admin ({db.dialect}): {email}")


if __name__ == "__main__":
    seed_admin()
