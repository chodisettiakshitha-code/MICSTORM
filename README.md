# MIC STORM 2027 — Official Hackathon Registration Platform

**CREATE WITHOUT LIMITS • THINK • BUILD • TRANSFORM**

Organized by **MIC College of Technology** in association with **DEVNOVATE**.

---

## Project Structure

```text
c:\HACK-MICSTORM/
├── api/
│   └── index.js                # Vercel Serverless Function entry (wraps Express app)
├── client/                     # React + Vite + Tailwind CSS Frontend
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js
│   ├── tailwind.config.js
│   ├── postcss.config.js
│   └── src/
│       ├── assets/hero-storm.jpg
│       ├── components/         # Navbar, Footer, CountdownTimer, LogoMark, CyberBackground, ProtectedRoute
│       ├── lib/                # api.js, config.js, receipt.js
│       └── pages/              # HomePage, RegisterPage, ConfirmationPage, VerifyPage, AdminLoginPage, AdminDashboardPage
├── server/                     # Node.js / Express + MongoDB Atlas Backend
│   ├── package.json
│   ├── tests/platform.test.js  # Automated unit & API security tests
│   └── src/
│       ├── app.js              # Exported Express app (shared by local dev & Vercel)
│       ├── server.js           # Local server runner
│       ├── config/             # env.js, db.js (cached serverless connection)
│       ├── middleware/         # auth.js, rateLimit.js, errorHandler.js
│       ├── models/             # Registration, PaymentRecord (+PaymentScreenshot), AdminUser, EmailNotification, Attendance, Settings
│       ├── routes/             # public.js, adminAuth.js, admin.js
│       ├── services/           # emailService, paymentService, qrService, storageService, registrationIdService
│       ├── utils/              # validation.js (Zod + magic bytes), security.js (bcrypt, JWT, HMAC QR tokens, CSV escape)
│       └── scripts/seedAdmin.js
├── package.json                # Unified npm workspaces root (single lockfile!)
├── package-lock.json
├── vercel.json                 # Vercel build, serverless API rewrite & SPA fallback
├── .env.example
└── .gitignore
```

---

## Root Cause of Previous `vite: command not found` (Exit Code 127)

In a split `client/` + `server/` project on Vercel:
1. If Vercel runs `npm install` at the root without `npm workspaces` (or with `NODE_ENV=production` skipping `devDependencies`), **`vite` inside `client/package.json` is never installed or not on `PATH`**, causing `sh: line 1: vite: command not found`.
2. Running Express via `server.listen()` does not work on Vercel because Vercel hosts APIs as **Serverless Functions** inside `api/`.

### How This Architecture Fixes It Permanently
- **Single npm workspaces root** (`"workspaces": ["client", "server"]`) with one unified `package-lock.json`.
- **`vercel.json`** explicitly sets:
  - `installCommand`: `"npm install --include=dev"` (ensures `vite` & `@vitejs/plugin-react` are always installed even if `NODE_ENV=production` is configured).
  - `buildCommand`: `"npm run build"` (runs `npm --workspace client run build`).
  - `outputDirectory`: `"client/dist"`.
  - `rewrites`: Routes `/api/(.*)` to `/api/index.js` first, and falls back all other paths to `/index.html` for React Router SPA routes (`/register`, `/verify/:token`, `/admin`).
- **`api/index.js`** exports the Express `app` directly with serverless-safe cached MongoDB connections and memory-only file uploads (capped at 3 MB, safely below Vercel's 4.5 MB request body limit).

---

## Local Development Setup

```bash
# 1. Install all dependencies across root, client, and server
npm install --include=dev

# 2. Copy environment template and fill in your credentials
cp .env.example .env

# 3. Seed your first Super Admin user (requires MONGODB_URI, ADMIN_DEFAULT_EMAIL, ADMIN_DEFAULT_PASSWORD)
npm run seed:admin

# 4. Run API (port 5000) + Frontend (port 5173) together
npm run dev
```

---

## Required Environment Variables (Vercel Dashboard → Project Settings → Environment Variables)

| Variable | Required | Purpose |
| --- | --- | --- |
| `NODE_ENV` | Yes | Set to `production` |
| `APP_BASE_URL` | Yes | Your live URL (e.g., `https://micstorm2027.vercel.app`) for QR verification URLs |
| `CORS_ORIGINS` | Yes | Comma-separated allowed origins |
| `MONGODB_URI` | Yes | MongoDB Atlas SRV connection string |
| `JWT_SECRET` | Yes | Strong random secret (≥ 32 chars) for Admin JWT auth |
| `QR_TOKEN_SECRET` | Yes | Distinct random secret (≥ 32 chars) for HMAC QR token generation |
| `ORGANIZER_NOTIFICATION_EMAIL` | Yes | `chodisettiakshitha@gmail.com` |
| `EMAIL_PROVIDER` | Yes | `smtp` or `resend` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM_NAME`, `SMTP_FROM_EMAIL` | If `smtp` | Gmail App Password / Brevo / Zoho SMTP credentials |
| `RESEND_API_KEY` | If `resend` | Resend API key (alternative to SMTP) |
| `BLOB_READ_WRITE_TOKEN` | Recommended | Vercel Blob persistent screenshot storage |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Alternative | Cloudinary screenshot storage |
| `ALLOW_MONGODB_SCREENSHOT_FALLBACK` | Optional | `true` stores screenshots inside MongoDB `payment_screenshots` (admin-auth gated) if Blob/Cloudinary are unset |
| `PAYMENT_VERIFICATION_PROVIDER` | Optional | `manual_upi` (default), `razorpay`, or `cashfree` |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Optional | For automated Razorpay server-side verification |
| `CASHFREE_CLIENT_ID`, `CASHFREE_CLIENT_SECRET`, `CASHFREE_ENV` | Optional | For automated Cashfree server-side verification |

---

## Database Setup (MongoDB Atlas)
1. Create a free M0 cluster on MongoDB Atlas.
2. Create a database user and copy the SRV URI into `MONGODB_URI`.
3. Under **Network Access**, allow Vercel serverless egress (`0.0.0.0/0` with strong credentials).
4. Collections created automatically with unique indexes:
   - `registrations` (`registrationId` unique, `transactionId` unique, `qrTokenHash` unique)
   - `payment_records` (`transactionId` unique)
   - `payment_screenshots` (fallback persistent storage when Blob/Cloudinary are unset)
   - `admin_users` (`email` unique)
   - `email_notifications`
   - `attendance` (`registration` unique & `registrationId` unique — blocks duplicate check-ins)
   - `settings` & `counters`

---

## Email Setup (`chodisettiakshitha@gmail.com`)
- **Option A (Gmail SMTP):** Enable 2-Step Verification on the sender Google account, create a 16-character App Password, and set `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_SECURE=true`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM_EMAIL`.
- **Option B (Resend API):** Set `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, and a verified `SMTP_FROM_EMAIL`.
- Registrations are **always saved to MongoDB before sending emails**. Delivery failures are retried automatically and logged in the Admin Dashboard **Email Logs** tab with one-click **Resend Emails**.

---

## Payment Verification & Admin Configuration
- No fake UPI IDs or QR codes are hardcoded.
- After signing in at `/admin/login`, open **Settings** to configure your official **UPI ID**, **Payee Name**, **Payment Instructions**, and **Official Payment QR Image**.
- When `PAYMENT_VERIFICATION_PROVIDER=manual_upi`, every valid, non-duplicate transaction is stored as **`Pending Verification`** until an authenticated admin reviews the UTR and screenshot and marks it **Verified** or **Rejected**.

---

## Deploying to Vercel
1. Push this repository to GitHub / GitLab / Bitbucket.
2. Import the project in Vercel and keep **Root Directory** as `.` (project root).
3. Verify Vercel detects `vercel.json` (`buildCommand: npm run build`, `outputDirectory: client/dist`).
4. Add all required environment variables above for **Production** (and Preview if desired).
5. Deploy. After the first deploy, run `npm run seed:admin` locally against your Atlas `MONGODB_URI` to create the initial Super Admin account, then sign in at `https://<your-domain>/admin/login`.
