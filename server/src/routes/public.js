import crypto from 'node:crypto';
import express from 'express';
import multer from 'multer';
import { connectDB, getDbStatus } from '../config/db.js';
import { EVENT_CONSTANTS, getEnv } from '../config/env.js';
import { registrationLimiter, verifyLimiter } from '../middleware/rateLimit.js';
import { Attendance } from '../models/Attendance.js';
import { PaymentRecord } from '../models/PaymentRecord.js';
import { Registration } from '../models/Registration.js';
import { Settings } from '../models/Settings.js';
import { sendRegistrationEmails } from '../services/emailService.js';
import { checkDuplicateTransactionId, verifyPaymentWithProvider } from '../services/paymentService.js';
import { createRegistrationQr, renderQrPngBuffer } from '../services/qrService.js';
import { generateRegistrationId } from '../services/registrationIdService.js';
import { storePaymentScreenshot, validateScreenshotFile } from '../services/storageService.js';
import { hashQrToken } from '../utils/security.js';
import { MAX_SCREENSHOT_BYTES, validateRegistrationPayload } from '../utils/validation.js';

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_SCREENSHOT_BYTES,
    files: 1,
    fields: 30,
  },
});

async function getEffectiveSettings() {
  const env = getEnv();
  try {
    await connectDB();
    let doc = await Settings.findOne({ key: 'global' }).lean();
    if (!doc) {
      doc = {
        upiId: env.defaultUpiId,
        upiPayeeName: env.defaultUpiPayeeName,
        upiInstructions:
          'Scan the official QR code or pay using the configured UPI ID. Enter the exact calculated fee (₹200 for 1 participant, ₹400 for 2 participants). After payment, enter your 12-digit UPI UTR / Reference ID and upload the payment screenshot.',
        paymentQrDataUrl: '',
        registrationDeadlineIso: EVENT_CONSTANTS.REGISTRATION_DEADLINE_ISO,
        registrationDeadlineLabel: EVENT_CONSTANTS.REGISTRATION_DEADLINE_LABEL,
        eventDateLabel: EVENT_CONSTANTS.EVENT_DATE_LABEL,
        eventTiming: EVENT_CONSTANTS.EVENT_TIMING,
        venue: EVENT_CONSTANTS.VENUE,
        organizerNotificationEmail: env.organizerNotificationEmail,
        registrationsOpen: true,
        paymentProvider: env.paymentVerificationProvider,
      };
    }
    return doc;
  } catch {
    return {
      upiId: env.defaultUpiId,
      upiPayeeName: env.defaultUpiPayeeName,
      upiInstructions:
        'Payment configuration is managed by the organizing committee. Please contact the student coordinators if UPI details are not yet displayed.',
      paymentQrDataUrl: '',
      registrationDeadlineIso: EVENT_CONSTANTS.REGISTRATION_DEADLINE_ISO,
      registrationDeadlineLabel: EVENT_CONSTANTS.REGISTRATION_DEADLINE_LABEL,
      eventDateLabel: EVENT_CONSTANTS.EVENT_DATE_LABEL,
      eventTiming: EVENT_CONSTANTS.EVENT_TIMING,
      venue: EVENT_CONSTANTS.VENUE,
      registrationsOpen: true,
      paymentProvider: env.paymentVerificationProvider,
    };
  }
}

router.get('/health', async (_req, res) => {
  const env = getEnv();
  let dbConnected = false;
  let dbStatus = getDbStatus();
  if (env.mongodbUri) {
    try {
      await connectDB();
      dbStatus = getDbStatus();
      dbConnected = dbStatus === 'connected';
    } catch {
      dbStatus = 'error';
    }
  }
  return res.json({
    success: true,
    service: 'MIC STORM 2027 API',
    runtime: process.version,
    environment: env.isVercel ? 'vercel-serverless' : env.nodeEnv,
    database: { configured: Boolean(env.mongodbUri), status: dbStatus, connected: dbConnected },
    email: {
      configured: Boolean((env.smtpHost && env.smtpUser && env.smtpPass) || env.resendApiKey),
      provider: env.emailProvider,
    },
    storage: {
      vercelBlob: Boolean(env.blobToken),
      cloudinary: Boolean(env.cloudinaryCloudName && env.cloudinaryApiKey && env.cloudinaryApiSecret),
      mongoFallback: env.allowMongoScreenshotFallback,
    },
    timestamp: new Date().toISOString(),
  });
});

// Public event details + admin-configured payment display info (NO secrets, NO personal data)
router.get('/config', async (_req, res) => {
  const settings = await getEffectiveSettings();
  const paymentConfigured = Boolean(settings.upiId || settings.paymentQrDataUrl);
  return res.json({
    success: true,
    event: {
      name: EVENT_CONSTANTS.EVENT_NAME,
      mainTagline: EVENT_CONSTANTS.MAIN_TAGLINE,
      secondaryTagline: EVENT_CONSTANTS.SECONDARY_TAGLINE,
      college: EVENT_CONSTANTS.COLLEGE,
      partner: EVENT_CONSTANTS.PARTNER,
      venue: settings.venue || EVENT_CONSTANTS.VENUE,
      registrationDeadlineIso: settings.registrationDeadlineIso || EVENT_CONSTANTS.REGISTRATION_DEADLINE_ISO,
      registrationDeadlineLabel: settings.registrationDeadlineLabel || EVENT_CONSTANTS.REGISTRATION_DEADLINE_LABEL,
      eventDateLabel: settings.eventDateLabel || EVENT_CONSTANTS.EVENT_DATE_LABEL,
      eventTiming: settings.eventTiming || EVENT_CONSTANTS.EVENT_TIMING,
      durationHours: EVENT_CONSTANTS.DURATION_HOURS,
      maxTeamSize: EVENT_CONSTANTS.MAX_TEAM_SIZE,
      feePerPerson: EVENT_CONSTANTS.FEE_PER_PERSON,
      currency: EVENT_CONSTANTS.CURRENCY,
      outsidersAllowed: EVENT_CONSTANTS.OUTSIDERS_ALLOWED,
      domains: EVENT_CONSTANTS.DOMAINS,
      coordinators: EVENT_CONSTANTS.COORDINATORS,
      registrationsOpen: settings.registrationsOpen !== false,
    },
    payment: {
      configured: paymentConfigured,
      provider: settings.paymentProvider || 'manual_upi',
      upiId: settings.upiId || '',
      upiPayeeName: settings.upiPayeeName || EVENT_CONSTANTS.COLLEGE,
      upiInstructions: settings.upiInstructions || '',
      paymentQrDataUrl: settings.paymentQrDataUrl || '',
    },
  });
});

// Registration submission (multipart/form-data with `payload` JSON + `screenshot` image)
router.post('/registrations', registrationLimiter, upload.single('screenshot'), async (req, res, next) => {
  try {
    await connectDB();

    const settings = await getEffectiveSettings();
    if (settings.registrationsOpen === false) {
      return res.status(403).json({
        success: false,
        code: 'REGISTRATIONS_CLOSED',
        message: 'Registrations for MIC STORM 2027 are currently closed.',
      });
    }

    // Parse payload from multipart field or direct JSON body
    let rawPayload = req.body;
    if (typeof req.body?.payload === 'string') {
      try {
        rawPayload = JSON.parse(req.body.payload);
      } catch {
        return res.status(400).json({
          success: false,
          message: 'Invalid registration payload format.',
        });
      }
    }

    // 1. Validate all form fields & compute authoritative fee server-side
    const validation = validateRegistrationPayload(rawPayload);
    if (!validation.ok) {
      return res.status(400).json({
        success: false,
        code: 'VALIDATION_ERROR',
        message: validation.errors[0]?.message || 'Please check the form fields and try again.',
        errors: validation.errors,
      });
    }

    const data = validation.data;

    // 2. Validate payment transaction ID format & server-side verification
    const paymentCheck = await verifyPaymentWithProvider({
      transactionId: data.transactionId,
      expectedAmount: data.registrationFee,
      currency: data.currency,
      provider: data.paymentProvider || settings.paymentProvider || 'manual_upi',
    });

    if (!paymentCheck.ok && paymentCheck.status === 'Rejected') {
      return res.status(400).json({
        success: false,
        code: 'INVALID_PAYMENT',
        message: paymentCheck.reason || 'Payment verification failed.',
      });
    }

    // 3. Reject duplicate transaction IDs BEFORE uploading screenshot or creating records
    const isDuplicate = await checkDuplicateTransactionId(data.transactionId);
    if (isDuplicate) {
      return res.status(409).json({
        success: false,
        code: 'DUPLICATE_TRANSACTION_ID',
        message:
          'This Transaction / Reference ID has already been submitted. Duplicate payment IDs are not permitted.',
      });
    }

    // 4. Validate screenshot (required for manual UPI; optional only if gateway API verified it)
    const needsScreenshot = paymentCheck.status !== 'Verified';
    if (needsScreenshot) {
      const fileCheck = validateScreenshotFile(req.file);
      if (!fileCheck.valid) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_SCREENSHOT',
          message: fileCheck.message,
        });
      }
    } else if (req.file) {
      const fileCheck = validateScreenshotFile(req.file);
      if (!fileCheck.valid) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_SCREENSHOT',
          message: fileCheck.message,
        });
      }
    }

    // 5. Generate unique registration ID & non-PII QR verification token
    const registrationId = await generateRegistrationId();
    const originHeader = req.headers.origin;
    const env = getEnv();
    const baseUrl =
      originHeader && (env.corsOrigins.includes(originHeader) || originHeader.endsWith('.vercel.app'))
        ? originHeader
        : env.appBaseUrl;

    const qrBundle = await createRegistrationQr(registrationId, baseUrl);

    // 6. Persist payment screenshot in cloud storage (or MongoDB fallback, never local disk)
    let screenshotMeta = {
      storageProvider: 'none',
      url: '',
      publicId: '',
      mimeType: '',
      sizeBytes: 0,
      originalName: '',
      screenshotDocId: null,
    };
    if (req.file) {
      screenshotMeta = await storePaymentScreenshot(req.file, registrationId, data.transactionId);
    }

    const registrationStatus =
      paymentCheck.status === 'Verified' ? 'Confirmed' : 'Pending Payment Verification';

    const ipRaw = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim();
    const sourceIpHash = ipRaw
      ? crypto.createHash('sha256').update(ipRaw + (env.qrTokenSecret || 'salt')).digest('hex').slice(0, 16)
      : '';

    // 7. Save Registration & PaymentRecord in MongoDB (unique indexes protect against race conditions)
    let registration;
    try {
      registration = await Registration.create({
        registrationId,
        teamName: data.teamName,
        collegeName: data.collegeName,
        collegeCategory: data.collegeCategory,
        department: data.department,
        yearOfStudy: data.yearOfStudy,
        domain: data.domain,
        teamLeader: data.teamLeader,
        hasSecondMember: data.hasSecondMember,
        secondMember: data.secondMember,
        participantCount: data.participantCount,
        registrationFee: data.registrationFee,
        currency: data.currency,
        transactionId: data.transactionId,
        paymentStatus: paymentCheck.status,
        registrationStatus,
        qrTokenHash: qrBundle.tokenHash,
        qrTokenPreview: qrBundle.token,
        qrCodeDataUrl: qrBundle.qrCodeDataUrl,
        sourceIpHash,
      });

      await PaymentRecord.create({
        registration: registration._id,
        registrationId,
        transactionId: data.transactionId,
        provider: paymentCheck.provider,
        expectedAmount: data.registrationFee,
        verifiedAmount: paymentCheck.verifiedAmount,
        currency: data.currency,
        status: paymentCheck.status,
        verificationMethod: paymentCheck.verificationMethod,
        providerResponseSummary: paymentCheck.summary,
        screenshot: screenshotMeta,
      });
    } catch (dbErr) {
      if (registration && registration._id && dbErr?.code === 11000) {
        await Registration.deleteOne({ _id: registration._id }).catch(() => {});
      }
      throw dbErr;
    }

    // 8. Trigger organizer + team leader emails AFTER DB save (never loses registration on email failure)
    const emailResults = await sendRegistrationEmails(registration, {
      verifyUrl: qrBundle.verifyUrl,
      organizerEmailOverride: settings.organizerNotificationEmail || env.organizerNotificationEmail,
    });

    // Return confirmation payload (includes QR + receipt info for the registering user session)
    return res.status(201).json({
      success: true,
      message:
        paymentCheck.status === 'Verified'
          ? 'Registration confirmed and payment verified!'
          : 'Registration saved! Your payment is queued for verification.',
      registration: {
        registrationId: registration.registrationId,
        teamName: registration.teamName,
        collegeName: registration.collegeName,
        collegeCategory: registration.collegeCategory,
        department: registration.department,
        yearOfStudy: registration.yearOfStudy,
        domain: registration.domain,
        teamLeaderName: registration.teamLeader.fullName,
        secondMemberName: registration.secondMember?.fullName || null,
        hasSecondMember: registration.hasSecondMember,
        participantCount: registration.participantCount,
        registrationFee: registration.registrationFee,
        currency: registration.currency,
        transactionIdMasked:
          registration.transactionId.length > 4
            ? `${'*'.repeat(Math.max(0, registration.transactionId.length - 4))}${registration.transactionId.slice(-4)}`
            : '****',
        paymentStatus: registration.paymentStatus,
        registrationStatus: registration.registrationStatus,
        qrCodeDataUrl: qrBundle.qrCodeDataUrl,
        verifyToken: qrBundle.token,
        verifyUrl: qrBundle.verifyUrl,
        createdAt: registration.createdAt,
        emailNotifications: {
          organizer: emailResults.organizer.status,
          leader: emailResults.leader.status,
        },
      },
    });
  } catch (err) {
    return next(err);
  }
});

// Public QR Verification endpoint — NEVER exposes email, mobile, collegeId, transactionId, or screenshot!
router.get('/verify/:token', verifyLimiter, async (req, res, next) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!token || token.length < 24 || token.length > 128) {
      return res.status(400).json({
        success: false,
        message: 'Invalid verification token format.',
      });
    }

    await connectDB();
    const tokenHash = hashQrToken(token);
    const reg = await Registration.findOne({ qrTokenHash: tokenHash })
      .select(
        'registrationId teamName teamLeader.fullName secondMember.fullName hasSecondMember domain participantCount registrationStatus paymentStatus createdAt'
      )
      .lean();

    if (!reg) {
      return res.status(404).json({
        success: false,
        message: 'No registration found matching this QR verification token.',
      });
    }

    const attendance = await Attendance.findOne({ registration: reg._id })
      .select('checkedInAt')
      .lean();

    return res.json({
      success: true,
      verification: {
        valid: true,
        registrationId: reg.registrationId,
        teamName: reg.teamName,
        teamLeaderName: reg.teamLeader?.fullName || '',
        secondMemberName: reg.hasSecondMember ? reg.secondMember?.fullName || null : null,
        domain: reg.domain,
        participantCount: reg.participantCount,
        registrationStatus: reg.registrationStatus,
        paymentStatus: reg.paymentStatus,
        checkedIn: Boolean(attendance),
        checkedInAt: attendance?.checkedInAt || null,
        registeredAt: reg.createdAt,
      },
    });
  } catch (err) {
    return next(err);
  }
});

// Downloadable PNG QR endpoint (requires valid opaque verification token)
router.get('/qr/:token.png', verifyLimiter, async (req, res, next) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!token || token.length < 24) {
      return res.status(400).send('Invalid QR token');
    }
    await connectDB();
    const tokenHash = hashQrToken(token);
    const reg = await Registration.findOne({ qrTokenHash: tokenHash }).select('registrationId').lean();
    if (!reg) {
      return res.status(404).send('QR code not found');
    }
    const env = getEnv();
    const verifyUrl = `${env.appBaseUrl}/verify/${token}`;
    const pngBuffer = await renderQrPngBuffer(verifyUrl);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Disposition', `attachment; filename="${reg.registrationId}-QR.png"`);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    return res.send(pngBuffer);
  } catch (err) {
    return next(err);
  }
});

export default router;
