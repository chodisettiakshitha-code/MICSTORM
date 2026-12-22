import mongoose from 'mongoose';

const attendanceSchema = new mongoose.Schema(
  {
    registration: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Registration',
      required: true,
      unique: true, // Prevents duplicate check-ins at DB level!
      index: true,
    },
    registrationId: {
      type: String,
      required: true,
      unique: true,
      index: true,
      uppercase: true,
    },
    teamName: { type: String, required: true },
    domain: { type: String, required: true },
    participantCount: { type: Number, required: true, enum: [1, 2] },
    checkedInAt: { type: Date, default: Date.now },
    checkedInBy: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser', default: null },
    checkedInByEmail: { type: String, default: '' },
    method: { type: String, enum: ['qr_scan', 'manual_admin'], default: 'manual_admin' },
    notes: { type: String, default: '', maxlength: 300 },
  },
  {
    timestamps: true,
    collection: 'attendance',
  }
);

export const Attendance =
  mongoose.models.Attendance || mongoose.model('Attendance', attendanceSchema);
