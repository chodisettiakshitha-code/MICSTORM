import mongoose from 'mongoose';

const paymentRecordSchema = new mongoose.Schema(
  {
    registration: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Registration',
      required: true,
      index: true,
    },
    registrationId: { type: String, required: true, index: true },
    transactionId: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
      uppercase: true,
    },
    provider: {
      type: String,
      enum: ['manual_upi', 'razorpay', 'cashfree'],
      default: 'manual_upi',
    },
    expectedAmount: { type: Number, required: true, enum: [200, 400] },
    verifiedAmount: { type: Number, default: null },
    currency: { type: String, default: 'INR' },
    status: {
      type: String,
      enum: ['Pending Verification', 'Verified', 'Rejected'],
      default: 'Pending Verification',
      index: true,
    },
    verificationMethod: {
      type: String,
      enum: ['manual_admin', 'provider_api', 'pending'],
      default: 'pending',
    },
    providerResponseSummary: { type: String, default: '', maxlength: 1000 },
    screenshot: {
      storageProvider: {
        type: String,
        enum: ['vercel_blob', 'cloudinary', 'mongodb', 'none'],
        default: 'none',
      },
      url: { type: String, default: '' },
      publicId: { type: String, default: '' },
      mimeType: { type: String, default: '' },
      sizeBytes: { type: Number, default: 0 },
      originalName: { type: String, default: '' },
      // Only populated when storageProvider === 'mongodb' (served strictly behind admin auth)
      screenshotDocId: { type: mongoose.Schema.Types.ObjectId, ref: 'PaymentScreenshot', default: null },
    },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser', default: null },
    reviewedByEmail: { type: String, default: '' },
    reviewedAt: { type: Date, default: null },
    rejectionReason: { type: String, default: '', maxlength: 500 },
  },
  {
    timestamps: true,
    collection: 'payment_records',
  }
);

export const PaymentRecord =
  mongoose.models.PaymentRecord || mongoose.model('PaymentRecord', paymentRecordSchema);

const paymentScreenshotSchema = new mongoose.Schema(
  {
    transactionId: { type: String, required: true, unique: true, uppercase: true },
    registrationId: { type: String, required: true, index: true },
    mimeType: { type: String, required: true, enum: ['image/png', 'image/jpeg', 'image/webp'] },
    sizeBytes: { type: Number, required: true },
    originalName: { type: String, default: 'payment-proof' },
    data: { type: Buffer, required: true },
  },
  {
    timestamps: true,
    collection: 'payment_screenshots',
  }
);

export const PaymentScreenshot =
  mongoose.models.PaymentScreenshot ||
  mongoose.model('PaymentScreenshot', paymentScreenshotSchema);
