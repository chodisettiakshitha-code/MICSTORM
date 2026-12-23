# MIC STORM 2027 — Official Hackathon Registration Platform

**CREATE WITHOUT LIMITS • THINK • BUILD • TRANSFORM**

Organized by **MIC College of Technology** in association with **DEVNOVATE**.

---

## Architecture

- **Frontend:** React 18 + Vite 6 + Tailwind CSS (`client/`) — unchanged UI, animations, colors, layout, and responsiveness
- **Backend:** **Python Flask 3 + PyMongo** (`backend/`) deployed as a **Vercel Python Serverless Function** (`api/index.py`)
- **Database:** **MongoDB Atlas** (`pymongo` + `dnspython` + `certifi` TLS for reliable SRV/SSL connections)
- **Email Delivery:** SMTP (TLS/SSL) or Resend API with retry + MongoDB audit logs (`email_notifications`)
- **Screenshot Storage:** Vercel Blob → Cloudinary → MongoDB `payment_screenshots` fallback (strictly admin-auth gated)

```text
c:\HACK-MICSTORM/
├── api/
│   └── index.py                     # Vercel Python Serverless Function entrypoint (exports Flask `app`)
├── backend/
│   ├── app.py                       # Flask app factory, CORS, security headers, blueprints, error handlers
│   ├── run.py                       # Local dev server (http://localhost:5000)
│   ├── seed_admin.py                # CLI script to seed/update initial super_admin user
│   ├── config/
│   │   ├── settings.py              # Environment loading & event constants
│   │   └── database.py              # Atlas-safe cached PyMongo client + idempotent indexes
│   ├── models/collections.py        # ObjectId/datetime serialization & atomic counters
│   ├── middleware/auth.py           # JWT + role-based access decorators (Bearer + HttpOnly cookie)
│   ├── routes/
│   │   ├── public_routes.py         # /api/health, /api/config, /api/registrations, /api/verify/<token>, /api/qr/<token>.png
│   │   ├── admin_auth_routes.py     # /api/admin/login, /api/admin/logout, /api/admin/me, /api/admin/bootstrap
│   │   └── admin_routes.py          # stats, list, detail, screenshots, payment, resend-email, check-in, export, settings, email-logs
│   ├── services/                    # qr_service, storage_service, payment_service, email_service, registration_id_service
│   ├── utils/                       # security (bcrypt, JWT, HMAC QR, CSV escape), validation, rate_limit
│   └── tests/test_api.py            # Full unit + live MongoDB E2E API test suite
├── client/                          # React + Vite frontend (outputs to client/dist)
├── requirements.txt                 # Python dependencies (auto-installed by Vercel)
├── vercel.json                      # Vite build + Python serverless /api rewrite + SPA fallback
├── package.json                     # Frontend/workspace scripts
└── .env.example
```

---

## Local Development

```bash
# 1. Install frontend dependencies
npm install --include=dev

# 2. Install Python backend dependencies
python -m pip install -r requirements.txt

# 3. Configure environment
cp .env.example .env

# 4. Seed initial super admin (requires MONGODB_URI, ADMIN_DEFAULT_EMAIL, ADMIN_DEFAULT_PASSWORD)
python -m backend.seed_admin

# 5. Run tests (unit + live MongoDB E2E)
python -m unittest backend.tests.test_api -v

# 6. Run backend + frontend together
npm run dev
# Or run separately:
#   python -m backend.run
#   npm --workspace client run dev -- --port 5174
```

---

## Vercel Deployment Steps (React/Vite + Python Flask)

1. Push the repository to GitHub (`.env`, `node_modules/`, `__pycache__/`, and `client/dist/` are gitignored).
2. Import the project in **Vercel** and keep **Root Directory** as `.` (project root).
3. Vercel automatically uses:
   - `vercel.json` → `installCommand: npm install --include=dev`, `buildCommand: npm run build`, `outputDirectory: client/dist`
   - `requirements.txt` → installs all Python packages for `api/index.py`
   - Rewrites `/api/(.*)` → `/api/index.py` (Python Flask serverless function) and `/(.*)` → `/index.html` (SPA fallback)
4. Add the required **Environment Variables** in **Vercel Dashboard → Project Settings → Environment Variables** (see below).
5. Click **Deploy**.
6. After deploying, seed your admin account once against your MongoDB Atlas cluster:
   ```bash
   python -m backend.seed_admin
   ```
7. Open `https://<your-domain>/admin/login`, go to **Settings**, and upload your official **UPI ID** and **Payment QR Code**.

### Required Vercel Environment Variables

| Variable | Required | Value / Notes |
| --- | --- | --- |
| `FLASK_ENV` / `NODE_ENV` | Yes | `production` |
| `APP_BASE_URL` | Yes | Your live Vercel URL (e.g., `https://micstorm2027.vercel.app`) |
| `CORS_ORIGINS` | Yes | Comma-separated allowed frontend origins |
| `MONGODB_URI` | Yes | MongoDB Atlas SRV URI (`mongodb+srv://...`) — allow `0.0.0.0/0` in Atlas Network Access |
| `JWT_SECRET` | Yes | Random 64-char hex (`python -c "import secrets; print(secrets.token_hex(32))"`) |
| `QR_TOKEN_SECRET` | Yes | Separate random 64-char hex |
| `ORGANIZER_NOTIFICATION_EMAIL` | Yes | `chodisettiakshitha@gmail.com` |
| `EMAIL_PROVIDER` | Yes | `smtp` or `resend` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM_NAME`, `SMTP_FROM_EMAIL` | If `smtp` | Gmail App Password / Brevo / Zoho SMTP credentials |
| `RESEND_API_KEY` | If `resend` | Resend API key |
| `BLOB_READ_WRITE_TOKEN` | Recommended | Vercel Blob storage for payment screenshots |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Alternative | Cloudinary image storage |
| `ALLOW_MONGODB_SCREENSHOT_FALLBACK` | Optional | `true` (stores validated binary in MongoDB behind admin auth if Blob/Cloudinary unset) |
| `PAYMENT_VERIFICATION_PROVIDER` | Optional | `manual_upi` (default), `razorpay`, or `cashfree` |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Optional | Only if using Razorpay |
| `CASHFREE_CLIENT_ID`, `CASHFREE_CLIENT_SECRET`, `CASHFREE_ENV` | Optional | Only if using Cashfree |
