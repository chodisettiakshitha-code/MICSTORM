import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { getEnv } from '../config/env.js';

const BCRYPT_ROUNDS = 12;

export async function hashPassword(password) {
  return bcrypt.hash(String(password), BCRYPT_ROUNDS);
}

export async function verifyPassword(password, hash) {
  if (!password || !hash) return false;
  return bcrypt.compare(String(password), String(hash));
}

export function signAdminToken(admin) {
  const { jwtSecret } = getEnv();
  if (!jwtSecret) {
    const err = new Error('JWT_SECRET is not configured on the server.');
    err.statusCode = 503;
    throw err;
  }
  return jwt.sign(
    {
      sub: String(admin._id),
      email: admin.email,
      role: admin.role,
      name: admin.name,
    },
    jwtSecret,
    { expiresIn: '12h', issuer: 'micstorm-2027', audience: 'micstorm-admin' }
  );
}

export function verifyAdminToken(token) {
  const { jwtSecret } = getEnv();
  if (!jwtSecret) {
    throw new Error('JWT_SECRET is not configured.');
  }
  return jwt.verify(token, jwtSecret, {
    issuer: 'micstorm-2027',
    audience: 'micstorm-admin',
  });
}

export function generateQrToken(registrationId) {
  const { qrTokenSecret } = getEnv();
  const nonce = crypto.randomBytes(16).toString('hex');
  const signature = crypto
    .createHmac('sha256', qrTokenSecret || 'fallback-ephemeral-do-not-use-prod')
    .update(`${registrationId}:${nonce}`)
    .digest('hex')
    .slice(0, 32);
  // Opaque URL-safe token containing zero PII
  return `${nonce}${signature}`;
}

export function hashQrToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

export function safeCompare(a, b) {
  const bufA = Buffer.from(String(a || ''));
  const bufB = Buffer.from(String(b || ''));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function sanitizeText(value, maxLen = 200) {
  if (value == null) return '';
  return String(value)
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function escapeCsvCell(value) {
  let str = String(value ?? '').replace(/\r?\n/g, ' ');
  // Prevent CSV/Excel formula injection
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function escapeRegex(input) {
  return String(input || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
