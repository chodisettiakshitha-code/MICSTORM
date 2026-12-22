import mongoose from 'mongoose';
import { EVENT_CONSTANTS } from '../config/env.js';

const memberSubSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 160 },
    mobile: { type: String, required: true, trim: true, maxlength: 20 },
    collegeId: { type: String, default: '', trim: true, maxlength: 60 },
  },
  { _id: false }
);

const registrationSchema = new mongoose.Schema(
  {
    registrationId: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
      uppercase: true,
    },
    teamName: { type: String, required: true, trim: true, maxlength: 80, index: true },
    collegeName: { type: String, required: true, trim: true, maxlength: 150, index: true },
    collegeCategory: {
      type: String,
      required: true,
      enum: ['MIC College', 'Other College'],
    },
    department: { type: String, required: true, trim: true, maxlength: 100 },
    yearOfStudy: {
      type: String,
      required: true,
      enum: ['1st Year', '2nd Year', '3rd Year', '4th Year', 'PG / Other'],
    },
    domain: {
      type: String,
      required: true,
      enum: EVENT_CONSTANTS.DOMAINS,
      index: true,
    },
    teamLeader: { type: memberSubSchema, required: true },
    hasSecondMember: { type: Boolean, default: false },
    secondMember: { type: memberSubSchema, default: null },
    participantCount: { type: Number, required: true, enum: [1, 2] },
    registrationFee: { type: Number, required: true, enum: [200, 400] },
    currency: { type: String, default: 'INR' },
    transactionId: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
      uppercase: true,
    },
    paymentStatus: {
      type: String,
      enum: ['Pending Verification', 'Verified', 'Rejected'],
      default: 'Pending Verification',
      index: true,
    },
    registrationStatus: {
      type: String,
      enum: ['Confirmed', 'Pending Payment Verification', 'Rejected', 'Cancelled'],
      default: 'Pending Payment Verification',
      index: true,
    },
    qrTokenHash: { type: String, required: true, unique: true, index: true },
    // Stored privately for re-generating/downloading the participant QR in admin panel or confirmation
    qrTokenPreview: { type: String, required: true, select: false },
    qrCodeDataUrl: { type: String, default: '' },
    emailDeliveryStatus: {
      organizer: {
        status: { type: String, enum: ['Pending', 'Sent', 'Failed', 'Skipped'], default: 'Pending' },
        sentAt: { type: Date, default: null },
        lastError: { type: String, default: '' },
      },
      leader: {
        status: { type: String, enum: ['Pending', 'Sent', 'Failed', 'Skipped'], default: 'Pending' },
        sentAt: { type: Date, default: null },
        lastError: { type: String, default: '' },
      },
    },
    sourceIpHash: { type: String, default: '' },
    notes: { type: String, default: '', maxlength: 500 },
  },
  {
    timestamps: true,
    collection: 'registrations',
  }
);

registrationSchema.index({ 'teamLeader.email': 1 });
registrationSchema.index({ createdAt: -1 });
registrationSchema.index({ domain: 1, paymentStatus: 1 });

export const Registration =
  mongoose.models.Registration || mongoose.model('Registration', registrationSchema);
