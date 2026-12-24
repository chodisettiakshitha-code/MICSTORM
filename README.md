# MIC STORM 2027 — Official Hackathon Registration Platform

**CREATE WITHOUT LIMITS • THINK • BUILD • TRANSFORM**

Organized by **MIC College of Technology** in association with **DEVNOVATE**.

---

## Architecture (Zero MongoDB)

- **Frontend:** React 18 + Vite 6 + Tailwind CSS (`client/`)
- **Backend:** **Python Flask 3** (`backend/`) deployed as a **Vercel Python Serverless Function** (`api/index.py`)
- **Database:**
  - **Local / Default:** **SQLite** (`backend/data/micstorm2027.db`) — tables & indexes created automatically on startup with **zero external database setup**.
  - **Vercel Serverless:** Works immediately with zero config using SQLite (`/tmp/micstorm2027.db`), **OR** set **`DATABASE_URL`** / **`POSTGRES_URL`** (Neon / Vercel Postgres / Supabase Postgres) for **100% durable cross-cold-start persistence** via pure-Python `pg8000` over SSL. *(No MongoDB anywhere.)*
- **Email Delivery:** SMTP (TLS/SSL) or Resend API with retry + database audit logs (`email_notifications`)
- **Screenshot Storage:** Vercel Blob → Cloudinary → Database BLOB/BYTEA (`payment_screenshots`, served strictly behind authenticated admin endpoint)

---

## Local Development

```bash
# 1. Install frontend dependencies
npm install --include=dev

# 2. Install Python dependencies
python -m pip install -r requirements.txt

# 3. Configure .env from template
cp .env.example .env

# 4. Run full test suite (uses isolated temporary SQLite DB)
python -m unittest backend.tests.test_api -v

# 5. Start backend (5000) + frontend (5174)
python -m backend.run
npm --workspace client run dev -- --port 5174
```

SQLite tables (`registrations`, `payment_records`, `payment_screenshots`, `admin_users`, `email_notifications`, `attendance`, `settings`, `counters`) are created automatically on startup. If `ADMIN_DEFAULT_EMAIL` and `ADMIN_DEFAULT_PASSWORD` (min 10 chars) are set, the initial `super_admin` user is seeded automatically too (or run `python -m backend.seed_admin`).

---

## Vercel Deployment Guide

1. Push to GitHub and import into **Vercel** with **Root Directory** set to `.` (project root).
2. Vercel automatically reads:
   - `vercel.json` → builds `client/dist` via Vite, routes `/api/(.*)` → `api/index.py` (Python Flask serverless), and falls back all other routes to `/index.html`.
   - `requirements.txt` → installs Flask, flask-cors, pg8000, certifi, python-dotenv, PyJWT, bcrypt, qrcode, Pillow, openpyxl, requests.
3. Configure **Environment Variables** in **Vercel Dashboard → Project Settings → Environment Variables**:
   - **Recommended Durable DB (No MongoDB):** Add a free **Neon Postgres** / **Vercel Postgres** integration (automatically sets `DATABASE_URL` / `POSTGRES_URL`) so registrations persist permanently across serverless cold starts.
   - *(Without `DATABASE_URL`, Flask runs cleanly on `/tmp/micstorm2027.db` with zero `MONGODB_URI` errors, though `/tmp` resets when serverless containers recycle.)*
   - **Secrets:** `FLASK_ENV=production`, `JWT_SECRET`, `QR_TOKEN_SECRET`, `APP_BASE_URL=https://<your-domain>.vercel.app`, `CORS_ORIGINS=https://<your-domain>.vercel.app`
   - **Admin Account:** `ADMIN_DEFAULT_NAME`, `ADMIN_DEFAULT_EMAIL`, `ADMIN_DEFAULT_PASSWORD` (≥ 10 chars)
   - **Email:** `ORGANIZER_NOTIFICATION_EMAIL=chodisettiakshitha@gmail.com`, plus SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM_NAME`, `SMTP_FROM_EMAIL`) **or** `EMAIL_PROVIDER=resend` + `RESEND_API_KEY` + `SMTP_FROM_EMAIL`
   - **Screenshots:** `BLOB_READ_WRITE_TOKEN` (Vercel Blob) or `CLOUDINARY_*`, with `ALLOW_DB_SCREENSHOT_FALLBACK=true`
4. Remove any old unused `MONGODB_URI` variable from Vercel Dashboard if still present.
5. Deploy!
