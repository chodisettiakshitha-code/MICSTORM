import { z } from 'zod';
import { EVENT_CONSTANTS } from '../config/env.js';
import { sanitizeText } from './security.js';

const indianMobileRegex = /^(?:\+?91[\s-]?)?[6-9]\d{9}$/;

export function normalizePhone(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  return digits;
}

export function normalizeTransactionId(value) {
  return sanitizeText(value, 64).toUpperCase().replace(/\s+/g, '');
}

const cleanString = (min, max, label) =>
  z
    .string({ required_error: `${label} is required.` })
    .transform((v) => sanitizeText(v, max))
    .refine((v) => v.length >= min, `${label} must be at least ${min} characters.`);

const optionalString = (max) =>
  z
    .string()
    .optional()
    .nullable()
    .transform((v) => (v ? sanitizeText(v, max) : ''));

const memberSchema = z.object({
  fullName: cleanString(2, 100, 'Full Name'),
  email: z
    .string({ required_error: 'Email address is required.' })
    .trim()
    .toLowerCase()
    .email('Please provide a valid email address.')
    .max(160),
  mobile: z
    .string({ required_error: 'Mobile number is required.' })
    .transform((v) => sanitizeText(v, 20))
    .refine((v) => indianMobileRegex.test(v), 'Enter a valid 10-digit Indian mobile number.'),
  collegeId: optionalString(60),
});

export const PAYMENT_PROVIDERS = ['manual_upi', 'upi', 'razorpay', 'cashfree'];

export const registrationSchema = z
  .object({
    teamName: cleanString(2, 80, 'Team Name'),
    collegeName: cleanString(2, 150, 'College / Institution Name'),
    collegeCategory: z.enum(['MIC College', 'Other College'], {
      errorMap: () => ({ message: 'College category must be MIC College or Other College.' }),
    }),
    department: cleanString(2, 100, 'Department / Branch'),
    yearOfStudy: z.enum(['1st Year', '2nd Year', '3rd Year', '4th Year', 'PG / Other'], {
      errorMap: () => ({ message: 'Please select a valid Year of Study.' }),
    }),
    domain: z.enum(EVENT_CONSTANTS.DOMAINS, {
      errorMap: () => ({ message: 'Please select one of the 4 official hackathon domains.' }),
    }),
    teamLeader: memberSchema,
    hasSecondMember: z.preprocess((val) => {
      if (typeof val === 'boolean') return val;
      if (typeof val === 'string') return val.toLowerCase() === 'true' || val === '1' || val === 'yes';
      return false;
    }, z.boolean()),
    secondMember: z.any().optional().nullable(),
    transactionId: z
      .string({ required_error: 'Payment transaction / reference ID is required.' })
      .transform((v) => normalizeTransactionId(v))
      .refine((v) => v.length >= 8, 'Transaction / Reference ID is required (minimum 8 characters).'),
    paymentProvider: z
      .enum(['manual_upi', 'upi', 'razorpay', 'cashfree'])
      .optional()
      .default('manual_upi'),
  })
  .superRefine((data, ctx) => {
    if (data.hasSecondMember) {
      const parsedSecond = memberSchema.safeParse(data.secondMember);
      if (!parsedSecond.success) {
        for (const issue of parsedSecond.error.issues) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['secondMember', ...issue.path],
            message: issue.message,
          });
        }
      } else {
        // Prevent leader & second member having identical email
        if (parsedSecond.data.email === data.teamLeader.email) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['secondMember', 'email'],
            message: 'Second member email must be different from the team leader email.',
          });
        }
      }
    }
  });

export function validateRegistrationPayload(rawPayload) {
  const parsed = registrationSchema.safeParse(rawPayload);
  if (!parsed.success) {
    const errors = parsed.error.issues.map((i) => ({
      field: i.path.join('.'),
      message: i.message,
    }));
    return { ok: false, errors };
  }

  const data = parsed.data;
  const participantCount = data.hasSecondMember ? 2 : 1;
  // Server-authoritative fee calculation (NEVER trust client-sent amount)
  const expectedFee = participantCount * EVENT_CONSTANTS.FEE_PER_PERSON;

  const cleanSecondMember = data.hasSecondMember
    ? {
        fullName: sanitizeText(data.secondMember.fullName, 100),
        email: String(data.secondMember.email).trim().toLowerCase(),
        mobile: normalizePhone(data.secondMember.mobile),
        collegeId: sanitizeText(data.secondMember.collegeId || '', 60),
      }
    : null;

  return {
    ok: true,
    data: {
      teamName: data.teamName,
      collegeName: data.collegeName,
      collegeCategory: data.collegeCategory,
      department: data.department,
      yearOfStudy: data.yearOfStudy,
      domain: data.domain,
      teamLeader: {
        fullName: data.teamLeader.fullName,
        email: data.teamLeader.email,
        mobile: normalizePhone(data.teamLeader.mobile),
        collegeId: data.teamLeader.collegeId || '',
      },
      hasSecondMember: data.hasSecondMember,
      secondMember: cleanSecondMember,
      participantCount,
      registrationFee: expectedFee,
      currency: EVENT_CONSTANTS.CURRENCY,
      transactionId: data.transactionId,
      paymentProvider: data.paymentProvider === 'upi' ? 'manual_upi' : data.paymentProvider,
    },
  };
}

export function validateTransactionIdFormat(transactionId, provider = 'manual_upi') {
  const id = normalizeTransactionId(transactionId);
  if (!id) {
    return { valid: false, reason: 'Transaction ID is missing.' };
  }
  const normalizedProvider = provider === 'upi' ? 'manual_upi' : String(provider || 'manual_upi').toLowerCase();

  switch (normalizedProvider) {
    case 'razorpay':
      if (!/^PAY_[A-Z0-9]{10,24}$/.test(id)) {
        return {
          valid: false,
          reason: 'Invalid Razorpay payment ID format. Expected format like pay_XXXXXXXXXXXXXX.',
        };
      }
      return { valid: true, normalizedId: id };

    case 'cashfree':
      if (!/^[A-Z0-9_-]{8,40}$/.test(id)) {
        return {
          valid: false,
          reason: 'Invalid Cashfree reference ID format (8–40 alphanumeric characters).',
        };
      }
      return { valid: true, normalizedId: id };

    case 'manual_upi':
    default:
      // Reject obvious junk/placeholder strings and repeated-digit dummy UTRs
      if (
        /^(?:TEST|DEMO|FAKE|DUMMY|SAMPLE|MOCK|NONE|NULL|NA|N\/A)[A-Z0-9_-]*$/i.test(id) ||
        /^(\d)\1{7,}$/.test(id) ||
        /^12345678\d*$/.test(id) ||
        /^X{6,}$/i.test(id)
      ) {
        return {
          valid: false,
          reason: 'Please enter your genuine UPI transaction / UTR reference ID.',
        };
      }
      // Accept standard 12-digit UPI UTRs OR valid bank/app reference IDs (10-30 alphanumeric)
      if (!/^(?:\d{12}|[A-Z0-9][A-Z0-9_-]{9,29})$/.test(id)) {
        return {
          valid: false,
          reason: 'Invalid UPI transaction / UTR format. Enter a 12-digit UTR or valid 10–30 character bank reference ID.',
        };
      }
      return { valid: true, normalizedId: id };
  }
}

export const ALLOWED_IMAGE_MIME = ['image/png', 'image/jpeg', 'image/webp'];
export const MAX_SCREENSHOT_BYTES = 3 * 1024 * 1024; // 3 MB (safely below Vercel's 4.5 MB limit)

export function validateImageMagicBytes(buffer, mimeType) {
  if (!buffer || buffer.length < 12) return false;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  const isPng =
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  // JPEG: FF D8 FF
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  // WebP: RIFF....WEBP
  const isWebp =
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  if (mimeType === 'image/png') return isPng;
  if (mimeType === 'image/jpeg') return isJpeg;
  if (mimeType === 'image/webp') return isWebp;
  return isPng || isJpeg || isWebp;
}

export const adminLoginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email required.'),
  password: z.string().min(6, 'Password is required.').max(128),
});

export const settingsUpdateSchema = z.object({
  upiId: z.string().max(120).optional().transform((v) => (v !== undefined ? sanitizeText(v, 120) : undefined)),
  upiPayeeName: z.string().max(120).optional().transform((v) => (v !== undefined ? sanitizeText(v, 120) : undefined)),
  upiInstructions: z.string().max(1000).optional().transform((v) => (v !== undefined ? sanitizeText(v, 1000) : undefined)),
  paymentQrDataUrl: z.string().max(1_500_000).optional(),
  registrationDeadlineIso: z.string().max(50).optional(),
  registrationDeadlineLabel: z.string().max(80).optional(),
  eventDateLabel: z.string().max(80).optional(),
  eventTiming: z.string().max(80).optional(),
  venue: z.string().max(300).optional(),
  organizerNotificationEmail: z.string().email().optional().or(z.literal('')),
  registrationsOpen: z.boolean().optional(),
  paymentProvider: z.enum(['manual_upi', 'razorpay', 'cashfree']).optional(),
});
