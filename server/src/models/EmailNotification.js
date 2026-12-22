import mongoose from 'mongoose';

const emailNotificationSchema = new mongoose.Schema(
  {
    registration: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Registration',
      required: true,
      index: true,
    },
    registrationId: { type: String, required: true, index: true },
    recipientType: {
      type: String,
      enum: ['organizer', 'leader', 'payment_update'],
      required: true,
    },
    to: { type: String, required: true, trim: true, lowercase: true },
    subject: { type: String, required: true, trim: true },
    provider: { type: String, enum: ['smtp', 'resend', 'unconfigured'], default: 'smtp' },
    status: {
      type: String,
      enum: ['Pending', 'Sent', 'Failed', 'Skipped'],
      default: 'Pending',
      index: true,
    },
    attempts: { type: Number, default: 0 },
    messageId: { type: String, default: '' },
    lastError: { type: String, default: '', maxlength: 1000 },
    sentAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    collection: 'email_notifications',
  }
);

emailNotificationSchema.index({ createdAt: -1 });

export const EmailNotification =
  mongoose.models.EmailNotification ||
  mongoose.model('EmailNotification', emailNotificationSchema);
