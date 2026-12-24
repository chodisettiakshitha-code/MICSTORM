"""Relational database layer supporting SQLite (default) and PostgreSQL (Vercel production).

- Local / default: Python built-in sqlite3 (WAL mode, FK constraints, UNIQUE indexes).
- Vercel production with DATABASE_URL / POSTGRES_URL (e.g. Neon / Vercel Postgres / Supabase):
  pure-Python pg8000 over SSL for durable cross-invocation persistence.
- Vercel without DATABASE_URL: falls back cleanly to /tmp/micstorm2027.db (works immediately
  without any external DB configuration; ephemeral across cold starts).
"""
import logging
import sqlite3
import ssl
import threading
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

import certifi

from backend.config.settings import get_env

logger = logging.getLogger("micstorm.db")


class DatabaseError(Exception):
    def __init__(self, message: str, status_code: int = 503, code: str = "DB_ERROR"):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code


class UniqueConstraintError(Exception):
    def __init__(self, detail: str = ""):
        super().__init__(detail)
        self.detail = detail


def _sqlite_schema() -> list[str]:
    return [
        """
        CREATE TABLE IF NOT EXISTS registrations (
            id TEXT PRIMARY KEY,
            registration_id TEXT NOT NULL UNIQUE,
            team_name TEXT NOT NULL,
            college_name TEXT NOT NULL,
            college_category TEXT NOT NULL,
            department TEXT NOT NULL,
            year_of_study TEXT NOT NULL,
            domain TEXT NOT NULL,
            leader_full_name TEXT NOT NULL,
            leader_email TEXT NOT NULL,
            leader_mobile TEXT NOT NULL,
            leader_college_id TEXT NOT NULL DEFAULT '',
            has_second_member INTEGER NOT NULL DEFAULT 0,
            second_full_name TEXT,
            second_email TEXT,
            second_mobile TEXT,
            second_college_id TEXT,
            participant_count INTEGER NOT NULL CHECK(participant_count IN (1, 2)),
            registration_fee INTEGER NOT NULL CHECK(registration_fee IN (200, 400)),
            currency TEXT NOT NULL DEFAULT 'INR',
            transaction_id TEXT NOT NULL UNIQUE,
            payment_status TEXT NOT NULL DEFAULT 'Pending Verification',
            registration_status TEXT NOT NULL DEFAULT 'Pending Payment Verification',
            qr_token_hash TEXT NOT NULL UNIQUE,
            qr_token_preview TEXT NOT NULL,
            qr_code_data_url TEXT NOT NULL DEFAULT '',
            email_org_status TEXT NOT NULL DEFAULT 'Pending',
            email_org_sent_at TEXT,
            email_org_last_error TEXT NOT NULL DEFAULT '',
            email_leader_status TEXT NOT NULL DEFAULT 'Pending',
            email_leader_sent_at TEXT,
            email_leader_last_error TEXT NOT NULL DEFAULT '',
            source_ip_hash TEXT NOT NULL DEFAULT '',
            notes TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """,
        "CREATE INDEX IF NOT EXISTS idx_reg_leader_email ON registrations(leader_email)",
        "CREATE INDEX IF NOT EXISTS idx_reg_domain ON registrations(domain)",
        "CREATE INDEX IF NOT EXISTS idx_reg_payment_status ON registrations(payment_status)",
        "CREATE INDEX IF NOT EXISTS idx_reg_created_at ON registrations(created_at)",
        """
        CREATE TABLE IF NOT EXISTS payment_records (
            id TEXT PRIMARY KEY,
            registration_pk TEXT NOT NULL UNIQUE,
            registration_id TEXT NOT NULL,
            transaction_id TEXT NOT NULL UNIQUE,
            provider TEXT NOT NULL DEFAULT 'manual_upi',
            expected_amount INTEGER NOT NULL,
            verified_amount REAL,
            currency TEXT NOT NULL DEFAULT 'INR',
            status TEXT NOT NULL DEFAULT 'Pending Verification',
            verification_method TEXT NOT NULL DEFAULT 'pending',
            provider_response_summary TEXT NOT NULL DEFAULT '',
            screenshot_storage_provider TEXT NOT NULL DEFAULT 'none',
            screenshot_url TEXT NOT NULL DEFAULT '',
            screenshot_public_id TEXT NOT NULL DEFAULT '',
            screenshot_mime_type TEXT NOT NULL DEFAULT '',
            screenshot_size_bytes INTEGER NOT NULL DEFAULT 0,
            screenshot_original_name TEXT NOT NULL DEFAULT '',
            screenshot_doc_id TEXT,
            reviewed_by TEXT,
            reviewed_by_email TEXT NOT NULL DEFAULT '',
            reviewed_at TEXT,
            rejection_reason TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (registration_pk) REFERENCES registrations(id) ON DELETE CASCADE
        )
        """,
        "CREATE INDEX IF NOT EXISTS idx_pay_status ON payment_records(status)",
        """
        CREATE TABLE IF NOT EXISTS payment_screenshots (
            id TEXT PRIMARY KEY,
            transaction_id TEXT NOT NULL UNIQUE,
            registration_id TEXT NOT NULL,
            mime_type TEXT NOT NULL,
            size_bytes INTEGER NOT NULL,
            original_name TEXT NOT NULL DEFAULT 'payment-proof',
            data BLOB NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """,
        "CREATE INDEX IF NOT EXISTS idx_shot_reg_id ON payment_screenshots(registration_id)",
        """
        CREATE TABLE IF NOT EXISTS admin_users (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            email TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'admin',
            is_active INTEGER NOT NULL DEFAULT 1,
            last_login_at TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS email_notifications (
            id TEXT PRIMARY KEY,
            registration_pk TEXT NOT NULL,
            registration_id TEXT NOT NULL,
            recipient_type TEXT NOT NULL,
            recipient_email TEXT NOT NULL,
            subject TEXT NOT NULL,
            provider TEXT NOT NULL DEFAULT 'smtp',
            status TEXT NOT NULL DEFAULT 'Pending',
            attempts INTEGER NOT NULL DEFAULT 0,
            message_id TEXT NOT NULL DEFAULT '',
            last_error TEXT NOT NULL DEFAULT '',
            sent_at TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (registration_pk) REFERENCES registrations(id) ON DELETE CASCADE
        )
        """,
        "CREATE INDEX IF NOT EXISTS idx_email_reg_pk ON email_notifications(registration_pk)",
        "CREATE INDEX IF NOT EXISTS idx_email_created_at ON email_notifications(created_at)",
        """
        CREATE TABLE IF NOT EXISTS attendance (
            id TEXT PRIMARY KEY,
            registration_pk TEXT NOT NULL UNIQUE,
            registration_id TEXT NOT NULL UNIQUE,
            team_name TEXT NOT NULL,
            domain TEXT NOT NULL,
            participant_count INTEGER NOT NULL,
            checked_in_at TEXT NOT NULL,
            checked_in_by TEXT,
            checked_in_by_email TEXT NOT NULL DEFAULT '',
            method TEXT NOT NULL DEFAULT 'manual_admin',
            notes TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (registration_pk) REFERENCES registrations(id) ON DELETE CASCADE
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            upi_id TEXT NOT NULL DEFAULT '',
            upi_payee_name TEXT NOT NULL DEFAULT '',
            upi_instructions TEXT NOT NULL DEFAULT '',
            payment_qr_data_url TEXT NOT NULL DEFAULT '',
            registration_deadline_iso TEXT NOT NULL DEFAULT '',
            registration_deadline_label TEXT NOT NULL DEFAULT '',
            event_date_label TEXT NOT NULL DEFAULT '',
            event_timing TEXT NOT NULL DEFAULT '',
            venue TEXT NOT NULL DEFAULT '',
            organizer_notification_email TEXT NOT NULL DEFAULT '',
            registrations_open INTEGER NOT NULL DEFAULT 1,
            payment_provider TEXT NOT NULL DEFAULT 'manual_upi',
            updated_by_email TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS counters (
            name TEXT PRIMARY KEY,
            seq INTEGER NOT NULL DEFAULT 0
        )
        """,
    ]


def _postgres_schema() -> list[str]:
    stmts = []
    for stmt in _sqlite_schema():
        pg = stmt.replace("BLOB NOT NULL", "BYTEA NOT NULL")
        pg = pg.replace("REAL", "DOUBLE PRECISION")
        stmts.append(pg)
    return stmts


def _qmark_to_pg(sql: str) -> str:
    """Convert SQLite `?` placeholders to `%s` safely (ignoring quoted strings)."""
    out: list[str] = []
    in_single = False
    for ch in sql:
        if ch == "'":
            in_single = not in_single
            out.append(ch)
        elif ch == "?" and not in_single:
            out.append("%s")
        else:
            out.append(ch)
    return "".join(out)


class DatabaseClient:
    """Unified thread-safe wrapper for SQLite (default) and PostgreSQL (optional)."""

    def __init__(self, dialect: str, target: str):
        self.dialect = dialect  # 'sqlite' or 'postgres'
        self.target = target
        self._lock = threading.RLock()
        self._conn = None
        self._connect_and_init()

    def _connect_sqlite(self):
        db_path = Path(self.target)
        db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(db_path), check_same_thread=False, timeout=15.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        try:
            conn.execute("PRAGMA journal_mode = WAL")
        except sqlite3.Error:
            pass
        return conn

    def _connect_postgres(self):
        import pg8000.dbapi as pg_dbapi

        parsed = urlparse(self.target)
        qs = parse_qs(parsed.query)
        sslmode = (qs.get("sslmode") or [""])[0].lower()
        use_ssl = sslmode in {"require", "verify-ca", "verify-full"} or (
            parsed.hostname and "localhost" not in parsed.hostname and "127.0.0.1" not in parsed.hostname
        )
        ssl_context = None
        if use_ssl:
            ssl_context = ssl.create_default_context(cafile=certifi.where())
            if sslmode == "require":
                ssl_context.check_hostname = False
                ssl_context.verify_mode = ssl.CERT_NONE

        conn = pg_dbapi.connect(
            user=unquote(parsed.username or ""),
            password=unquote(parsed.password or ""),
            host=parsed.hostname or "localhost",
            port=parsed.port or 5432,
            database=(parsed.path or "/postgres").lstrip("/") or "postgres",
            ssl_context=ssl_context,
            timeout=10,
        )
        conn.autocommit = True
        return conn

    def _connect_and_init(self) -> None:
        with self._lock:
            if self.dialect == "postgres":
                self._conn = self._connect_postgres()
                cur = self._conn.cursor()
                for stmt in _postgres_schema():
                    cur.execute(stmt)
                cur.close()
                logger.info("Connected to PostgreSQL database and initialized tables.")
            else:
                self._conn = self._connect_sqlite()
                for stmt in _sqlite_schema():
                    self._conn.execute(stmt)
                self._conn.commit()
                logger.info("Connected to SQLite database at '%s' and initialized tables.", self.target)

    def _is_integrity_error(self, err: Exception) -> bool:
        if isinstance(err, sqlite3.IntegrityError):
            return True
        name = type(err).__name__
        return name in {"IntegrityError", "UniqueViolation"} or "unique constraint" in str(err).lower() or "duplicate key" in str(err).lower()

    def _prepare(self, sql: str, params: tuple | list) -> tuple[str, tuple]:
        if self.dialect == "postgres":
            return _qmark_to_pg(sql), tuple(params)
        return sql, tuple(params)

    def _rows_to_dicts(self, cur) -> list[dict[str, Any]]:
        if self.dialect == "sqlite":
            return [dict(r) for r in cur.fetchall()]
        cols = [d[0] for d in (cur.description or [])]
        return [dict(zip(cols, row)) for row in cur.fetchall()]

    def execute(self, sql: str, params: tuple | list = ()) -> int:
        with self._lock:
            q, p = self._prepare(sql, params)
            try:
                cur = self._conn.cursor()
                cur.execute(q, p)
                if self.dialect == "sqlite":
                    self._conn.commit()
                rowcount = cur.rowcount
                cur.close()
                return rowcount
            except Exception as err:
                if self.dialect == "sqlite":
                    try:
                        self._conn.rollback()
                    except Exception:
                        pass
                if self._is_integrity_error(err):
                    raise UniqueConstraintError(str(err)) from err
                raise

    def fetch_one(self, sql: str, params: tuple | list = ()) -> dict[str, Any] | None:
        with self._lock:
            q, p = self._prepare(sql, params)
            cur = self._conn.cursor()
            cur.execute(q, p)
            rows = self._rows_to_dicts(cur)
            cur.close()
            return rows[0] if rows else None

    def fetch_all(self, sql: str, params: tuple | list = ()) -> list[dict[str, Any]]:
        with self._lock:
            q, p = self._prepare(sql, params)
            cur = self._conn.cursor()
            cur.execute(q, p)
            rows = self._rows_to_dicts(cur)
            cur.close()
            return rows

    def next_sequence(self, name: str = "registration_ms27") -> int:
        with self._lock:
            if self.dialect == "postgres":
                cur = self._conn.cursor()
                cur.execute(
                    "INSERT INTO counters (name, seq) VALUES (%s, 1) "
                    "ON CONFLICT (name) DO UPDATE SET seq = counters.seq + 1 "
                    "RETURNING seq",
                    (name,),
                )
                row = cur.fetchone()
                cur.close()
                return int(row[0])
            else:
                cur = self._conn.cursor()
                cur.execute(
                    "INSERT INTO counters (name, seq) VALUES (?, 1) "
                    "ON CONFLICT(name) DO UPDATE SET seq = seq + 1",
                    (name,),
                )
                cur.execute("SELECT seq FROM counters WHERE name = ?", (name,))
                row = cur.fetchone()
                self._conn.commit()
                cur.close()
                return int(row[0])

    def ping(self) -> bool:
        row = self.fetch_one("SELECT 1 AS ok")
        return bool(row and row.get("ok") == 1)

    def close(self) -> None:
        with self._lock:
            if self._conn is not None:
                try:
                    self._conn.close()
                except Exception:
                    pass
                self._conn = None


_db_lock = threading.Lock()
_db_instance: DatabaseClient | None = None
_cached_key: str = ""


def _resolve_backend(env: dict) -> tuple[str, str]:
    if env["database_url"]:
        return ("postgres", env["database_url"])
    return ("sqlite", env["sqlite_db_path"])


def get_db() -> DatabaseClient:
    """Return initialized DatabaseClient (SQLite by default, PostgreSQL if DATABASE_URL set)."""
    global _db_instance, _cached_key
    env = get_env()
    dialect, target = _resolve_backend(env)
    key = f"{dialect}:{target}"

    if _db_instance is not None and _cached_key == key:
        return _db_instance

    with _db_lock:
        if _db_instance is not None and _cached_key == key:
            return _db_instance
        try:
            if _db_instance is not None:
                _db_instance.close()
            _db_instance = DatabaseClient(dialect, target)
            _cached_key = key
            return _db_instance
        except Exception as err:
            logger.exception("Database initialization failed (%s): %s", dialect, err)
            raise DatabaseError(
                f"Unable to initialize {dialect} database: {err}",
                status_code=503,
                code="DB_CONNECTION_FAILED",
            ) from err


def init_db() -> DatabaseClient:
    return get_db()


def get_db_status() -> dict:
    env = get_env()
    dialect, target = _resolve_backend(env)
    try:
        db = get_db()
        ok = db.ping()
        return {
            "configured": True,
            "engine": dialect,
            "persistent": (dialect == "postgres") or (not env["is_vercel"]),
            "status": "connected" if ok else "error",
            "connected": ok,
        }
    except Exception as err:
        logger.warning("DB health check failed: %s", err)
        return {
            "configured": True,
            "engine": dialect,
            "persistent": (dialect == "postgres") or (not env["is_vercel"]),
            "status": "error",
            "connected": False,
        }


def reset_db_cache() -> None:
    global _db_instance, _cached_key
    with _db_lock:
        if _db_instance is not None:
            _db_instance.close()
        _db_instance = None
        _cached_key = ""
