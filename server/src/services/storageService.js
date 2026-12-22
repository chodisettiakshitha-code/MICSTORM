import crypto from 'node:crypto';
import { put } from '@vercel/blob';
import { getEnv } from '../config/env.js';
import { PaymentScreenshot } from '../models/PaymentRecord.js';
import {
  ALLOWED_IMAGE_MIME,
  MAX_SCREENSHOT_BYTES,
  validateImageMagicBytes,
} from '../utils/validation.js';

function sanitizeFileExt(mimeType) {
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'image/webp') return 'webp';
  return 'jpg';
}

export function validateScreenshotFile(file) {
  if (!file) {
    return { valid: false, message: 'Payment screenshot upload is required.' };
  }
  if (!ALLOWED_IMAGE_MIME.includes(file.mimetype)) {
    return {
      valid: false,
      message: 'Invalid file type. Only PNG, JPG/JPEG, and WebP screenshots are allowed.',
    };
  }
  if (file.size > MAX_SCREENSHOT_BYTES) {
    return {
      valid: false,
      message: `Payment screenshot exceeds maximum size of ${MAX_SCREENSHOT_BYTES / (1024 * 1024)} MB.`,
    };
  }
  if (!validateImageMagicBytes(file.buffer, file.mimetype)) {
    return {
      valid: false,
      message: 'Uploaded file content does not match a valid PNG, JPEG, or WebP image.',
    };
  }
  return { valid: true };
}

async function uploadToCloudinary(file, folder = 'micstorm-2027/payments', env) {
  const timestamp = Math.floor(Date.now() / 1000);
  const publicId = `pay-${crypto.randomBytes(10).toString('hex')}`;
  const signString = `folder=${folder}&public_id=${publicId}&timestamp=${timestamp}${env.cloudinaryApiSecret}`;
  const signature = crypto.createHash('sha1').update(signString).digest('hex');

  const form = new FormData();
  const blob = new Blob([file.buffer], { type: file.mimetype });
  form.append('file', blob, `${publicId}.${sanitizeFileExt(file.mimetype)}`);
  form.append('api_key', env.cloudinaryApiKey);
  form.append('timestamp', String(timestamp));
  form.append('folder', folder);
  form.append('public_id', publicId);
  form.append('signature', signature);

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(env.cloudinaryCloudName)}/image/upload`;
  const resp = await fetch(endpoint, { method: 'POST', body: form });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Cloudinary upload failed (${resp.status}): ${errText.slice(0, 200)}`);
  }
  const data = await resp.json();
  return {
    storageProvider: 'cloudinary',
    url: data.secure_url,
    publicId: data.public_id,
    mimeType: file.mimetype,
    sizeBytes: file.size,
    originalName: (file.originalname || 'payment-proof').slice(0, 120),
    screenshotDocId: null,
  };
}

/**
 * Stores validated payment screenshot persistently (never on local disk!).
 * Priority:
 *  1. Vercel Blob (when BLOB_READ_WRITE_TOKEN is configured)
 *  2. Cloudinary (when CLOUDINARY_* credentials are configured)
 *  3. MongoDB PaymentScreenshot collection (when ALLOW_MONGODB_SCREENSHOT_FALLBACK=true;
 *     served exclusively behind authenticated admin API)
 */
export async function storePaymentScreenshot(file, registrationId, transactionId) {
  const validation = validateScreenshotFile(file);
  if (!validation.valid) {
    const err = new Error(validation.message);
    err.statusCode = 400;
    throw err;
  }

  const env = getEnv();
  const ext = sanitizeFileExt(file.mimetype);
  const safeName = `micstorm-2027/payments/${registrationId}-${crypto.randomBytes(6).toString('hex')}.${ext}`;

  // 1. Vercel Blob
  if (env.blobToken) {
    const result = await put(safeName, file.buffer, {
      access: 'public',
      contentType: file.mimetype,
      token: env.blobToken,
      addRandomSuffix: false,
    });
    return {
      storageProvider: 'vercel_blob',
      url: result.url,
      publicId: result.pathname || safeName,
      mimeType: file.mimetype,
      sizeBytes: file.size,
      originalName: (file.originalname || 'payment-proof').slice(0, 120),
      screenshotDocId: null,
    };
  }

  // 2. Cloudinary
  if (env.cloudinaryCloudName && env.cloudinaryApiKey && env.cloudinaryApiSecret) {
    return uploadToCloudinary(file, 'micstorm-2027/payments', env);
  }

  // 3. Persistent MongoDB binary storage (never local disk; strictly admin-auth gated)
  if (env.allowMongoScreenshotFallback) {
    const doc = await PaymentScreenshot.create({
      transactionId: transactionId.toUpperCase(),
      registrationId,
      mimeType: file.mimetype,
      sizeBytes: file.size,
      originalName: (file.originalname || 'payment-proof').slice(0, 120),
      data: file.buffer,
    });
    return {
      storageProvider: 'mongodb',
      url: `/api/admin/screenshots/${doc._id}`,
      publicId: String(doc._id),
      mimeType: file.mimetype,
      sizeBytes: file.size,
      originalName: doc.originalName,
      screenshotDocId: doc._id,
    };
  }

  const err = new Error(
    'Persistent screenshot cloud storage is not configured. Configure Vercel Blob or Cloudinary environment variables.'
  );
  err.statusCode = 503;
  err.code = 'STORAGE_NOT_CONFIGURED';
  throw err;
}
