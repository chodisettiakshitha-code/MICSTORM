from backend.app import app
from backend.config.database import DatabaseError, get_db
from backend.config.settings import EVENT_CONSTANTS, get_env


def main() -> None:
    env = get_env()
    if env["mongodb_uri"]:
        try:
            get_db()
            print("[DB] Connected to MongoDB successfully.")
        except DatabaseError as err:
            print(f"[DB] Initial connection warning: {err.message}")
    else:
        print("[DB] MONGODB_URI is not set. Configure .env to enable persistence.")

    print(f"\n⚡ {EVENT_CONSTANTS['EVENT_NAME']} Python Flask API running at http://localhost:{env['port']}")
    print(f"   Health Check: http://localhost:{env['port']}/api/health")
    print(f"   Organizer Notification Email: {env['organizer_notification_email']}\n")

    app.run(host="0.0.0.0", port=env["port"], debug=not env["is_production"], use_reloader=False)


if __name__ == "__main__":
    main()
