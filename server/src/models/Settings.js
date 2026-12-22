import mongoose from 'mongoose';
import { EVENT_CONSTANTS } from '../config/env.js';

const settingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'global', unique: true },
    upiId: { type: String, default: '', trim: true },
    upiPayeeName: { type: String, default: EVENT_CONSTANTS.COLLEGE, trim: true },
    upiInstructions: {
      type: String,
      default:
        'Scan the official QR code or pay using the configured UPI ID. Enter the exact fee shown above (₹200 for 1 participant, ₹400 for 2 participants). After completing payment, copy your 12-digit UPI UTR / Reference ID and upload a clear payment screenshot.',
    },
    // Admin uploads official payment QR image (data URL or HTTPS URL) — never invented!
    paymentQrDataUrl: { type: String, default: '' },
    registrationDeadlineIso: { type: String, default: EVENT_CONSTANTS.REGISTRATION_DEADLINE_ISO },
    registrationDeadlineLabel: { type: String, default: EVENT_CONSTANTS.REGISTRATION_DEADLINE_LABEL },
    eventDateLabel: { type: String, default: EVENT_CONSTANTS.EVENT_DATE_LABEL },
    eventTiming: { type: String, default: EVENT_CONSTANTS.EVENT_TIMING },
    venue: { type: String, default: EVENT_CONSTANTS.VENUE },
    organizerNotificationEmail: {
      type: String,
      default: EVENT_CONSTANTS.ORGANIZER_EMAIL_DEFAULT,
      trim: true,
      lowercase: true,
    },
    registrationsOpen: { type: Boolean, default: true },
    paymentProvider: {
      type: String,
      enum: ['manual_upi', 'razorpay', 'cashfree'],
      default: 'manual_upi',
    },
    updatedByEmail: { type: String, default: '' },
  },
  {
    timestamps: true,
    collection: 'settings',
  }
);

export const Settings =
  mongoose.models.Settings || mongoose.model('Settings', settingsSchema);

const counterSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true },
    seq: { type: Number, default: 1000 },
  },
  { collection: 'counters' }
);

export const Counter =
  mongoose.models.Counter || mongoose.model('Counter', counterSchema);
