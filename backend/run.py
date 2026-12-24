from backend.app import app
from backend.config.database import get_db_status
from backend.config.settings import EVENT_CONSTANTS, get_env


def main() -> None:
    env = get_env()
    status = get_db_status()
    print(f"[DB] Engine: {status['engine']} | Connected: {status['connected']} | Persistent: {status['persistent']}")
    if status["engine"] == "sqlite":
        print(f"[DB] SQLite Path: {env['sqlite_db_path']}")

    print(f"\n⚡ {EVENT_CONSTANTS['EVENT_NAME']} Python Flask API running at http://localhost:{env['port']}")
    print(f"   Health Check: http://localhost:{env['port']}/api/health")
    print(f"   Organizer Notification Email: {env['organizer_notification_email']}\n")

    app.run(host="0.0.0.0", port=env["port"], debug=not env["is_production"], use_reloader=False)


if __name__ == "__main__":
    main()
