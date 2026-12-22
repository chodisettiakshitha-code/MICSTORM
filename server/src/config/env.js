import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load root .env if present (safe no-op on Vercel where env vars are injected)
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

const isProduction = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

export const EVENT_CONSTANTS = Object.freeze({
  EVENT_NAME: 'MIC STORM 2027',
  MAIN_TAGLINE: 'CREATE WITHOUT LIMITS',
  SECONDARY_TAGLINE: 'THINK • BUILD • TRANSFORM',
  COLLEGE: 'MIC College of Technology',
  PARTNER: 'DEVNOVATE',
  VENUE: 'MIC College of Technology, Kanchikacherla, NTR District, Andhra Pradesh – 521180',
  REGISTRATION_DEADLINE_ISO: '2027-01-20T23:59:59+05:30',
  REGISTRATION_DEADLINE_LABEL: 'January 20, 2027',
  EVENT_DATE_LABEL: 'Announcing Soon',
  EVENT_TIMING: '9:00 AM – 4:00 PM',
  DURATION_HOURS: 6,
  MAX_TEAM_SIZE: 2,
  FEE_PER_PERSON: 200,
  CURRENCY: 'INR',
  OUTSIDERS_ALLOWED: true,
  DOMAINS: ['AI / ML', 'Cybersecurity', 'Blockchain', 'Emerging Technologies'],
  COORDINATORS: [
    { name: 'B. Mahesh', phone: '8341457479' },
    { name: 'B. Pavan', phone: '9347805071' },
  ],
  ORGANIZER_EMAIL_DEFAULT: 'chodisettiakshitha@gmail.com',
});

export function getEnv() {
  return {
    nodeEnv: process.env.NODE_ENV || 'development',
    isProduction,
    isVercel: Boolean(process.env.VERCEL),
    port: Number(process.env.PORT || 5000),
    appBaseUrl: (process.env.APP_BASE_URL || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'http://localhost:5173')).replace(/\/+$/, ''),
    corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:5173,http://localhost:3000')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    mongodbUri: process.env.MONGODB_URI || '',
    jwtSecret: process.env.JWT_SECRET || (!isProduction ? 'dev-only-jwt-secret-change-in-production-32chars' : ''),
    qrTokenSecret: process.env.QR_TOKEN_SECRET || (!isProduction ? 'dev-only-qr-secret-change-in-production-32chars' : ''),
    organizerNotificationEmail: process.env.ORGANIZER_NOTIFICATION_EMAIL || EVENT_CONSTANTS.ORGANIZER_EMAIL_DEFAULT,
    emailProvider: (process.env.EMAIL_PROVIDER || 'smtp').toLowerCase(),
    smtpHost: process.env.SMTP_HOST || '',
    smtpPort: Number(process.env.SMTP_PORT || 465),
    smtpSecure: String(process.env.SMTP_SECURE ?? 'true').toLowerCase() === 'true',
    smtpUser: process.env.SMTP_USER || '',
    smtpPass: process.env.SMTP_PASS || '',
    smtpFromName: process.env.SMTP_FROM_NAME || EVENT_CONSTANTS.EVENT_NAME,
    smtpFromEmail: process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER || '',
    resendApiKey: process.env.RESEND_API_KEY || '',
    blobToken: process.env.BLOB_READ_WRITE_TOKEN || '',
    cloudinaryCloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
    cloudinaryApiKey: process.env.CLOUDINARY_API_KEY || '',
    cloudinaryApiSecret: process.env.CLOUDINARY_API_SECRET || '',
    allowMongoScreenshotFallback: String(process.env.ALLOW_MONGODB_SCREENSHOT_FALLBACK ?? 'true').toLowerCase() === 'true',
    paymentVerificationProvider: (process.env.PAYMENT_VERIFICATION_PROVIDER || 'manual_upi').toLowerCase(),
    razorpayKeyId: process.env.RAZORPAY_KEY_ID || '',
    razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET || '',
    cashfreeClientId: process.env.CASHFREE_CLIENT_ID || '',
    cashfreeClientSecret: process.env.CASHFREE_CLIENT_SECRET || '',
    cashfreeEnv: (process.env.CASHFREE_ENV || 'production').toLowerCase(),
    defaultUpiId: process.env.DEFAULT_UPI_ID || '',
    defaultUpiPayeeName: process.env.DEFAULT_UPI_PAYEE_NAME || EVENT_CONSTANTS.COLLEGE,
  };
}

export function assertProductionSecrets() {
  const env = getEnv();
  const missing = [];
  if (env.isProduction) {
    if (!env.jwtSecret || env.jwtSecret.length < 24) missing.push('JWT_SECRET');
    if (!env.qrTokenSecret || env.qrTokenSecret.length < 24) missing.push('QR_TOKEN_SECRET');
  }
  return missing;
}
