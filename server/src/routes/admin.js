import ExcelJS from 'exceljs';
import express from 'express';
import mongoose from 'mongoose';
import { connectDB } from '../config/db.js';
import { EVENT_CONSTANTS, getEnv } from '../config/env.js';
import { requireAdminAuth, requireRole } from '../middleware/auth.js';
import { Attendance } from '../models/Attendance.js';
import { EmailNotification } from '../models/EmailNotification.js';
import { PaymentRecord, PaymentScreenshot } from '../models/PaymentRecord.js';
import { Registration } from '../models/Registration.js';
import { Settings } from '../models/Settings.js';
import {
  sendPaymentStatusUpdateEmail,
  sendRegistrationEmails,
} from '../services/emailService.js';
import { escapeCsvCell, escapeRegex, hashQrToken, sanitizeText } from '../utils/security.js';
import { settingsUpdateSchema } from '../utils/validation.js';

const router = express.Router();

// Protect every route in this router
router.use(requireAdminAuth);

// Dashboard KPIs and domain breakdown
router.get('/stats', async (_req, res, next) => {
  try {
    await connectDB();

    const [totals, domainCounts, paymentCounts, attendanceCount, recentEmails] = await Promise.all([
      Registration.aggregate([
        {
          $group: {
            _id: null,
            totalRegistrations: { $sum: 1 },
            totalParticipants: { $sum: '$participantCount' },
            singleMemberTeams: { $sum: { $cond: [{ $eq: ['$participantCount', 1] }, 1, 0] } },
            twoMemberTeams: { $sum: { $cond: [{ $eq: ['$participantCount', 2] }, 1, 0] } },
            expectedRevenue: { $sum: '$registrationFee' },
            verifiedRevenue: {
              $sum: { $cond: [{ $eq: ['$paymentStatus', 'Verified'] }, '$registrationFee', 0] },
            },
          },
        },
      ]),
      Registration.aggregate([
        { $group: { _id: '$domain', count: { $sum: 1 }, participants: { $sum: '$participantCount' } } },
      ]),
      Registration.aggregate([{ $group: { _id: '$paymentStatus', count: { $sum: 1 } } }]),
      Attendance.countDocuments(),
      EmailNotification.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    ]);

    const t = totals[0] || {
      totalRegistrations: 0,
      totalParticipants: 0,
      singleMemberTeams: 0,
      twoMemberTeams: 0,
      expectedRevenue: 0,
      verifiedRevenue: 0,
    };

    const paymentMap = { 'Pending Verification': 0, Verified: 0, Rejected: 0 };
    for (const row of paymentCounts) paymentMap[row._id] = row.count;

    const domainMap = EVENT_CONSTANTS.DOMAINS.map((domain) => {
      const found = domainCounts.find((d) => d._id === domain);
      return { domain, count: found?.count || 0, participants: found?.participants || 0 };
    });

    const emailMap = { Sent: 0, Failed: 0, Skipped: 0, Pending: 0 };
    for (const row of recentEmails) emailMap[row._id] = row.count;

    return res.json({
      success: true,
      stats: {
        totalRegistrations: t.totalRegistrations,
        totalParticipants: t.totalParticipants,
        singleMemberTeams: t.singleMemberTeams,
        twoMemberTeams: t.twoMemberTeams,
        expectedRevenue: t.expectedRevenue,
        verifiedRevenue: t.verifiedRevenue,
        pendingPayments: paymentMap['Pending Verification'],
        verifiedPayments: paymentMap.Verified,
        rejectedPayments: paymentMap.Rejected,
        checkedInTeams: attendanceCount,
        domains: domainMap,
        emailSummary: emailMap,
      },
    });
  } catch (err) {
    return next(err);
  }
});

function buildFilterQuery(query) {
  const filter = {};
  if (query.domain && EVENT_CONSTANTS.DOMAINS.includes(query.domain)) {
    filter.domain = query.domain;
  }
  if (
    query.paymentStatus &&
    ['Pending Verification', 'Verified', 'Rejected'].includes(query.paymentStatus)
  ) {
    filter.paymentStatus = query.paymentStatus;
  }
  if (query.collegeCategory && ['MIC College', 'Other College'].includes(query.collegeCategory)) {
    filter.collegeCategory = query.collegeCategory;
  }
  if (query.college) {
    filter.collegeName = { $regex: escapeRegex(String(query.college).trim()), $options: 'i' };
  }
  if (query.search) {
    const rx = { $regex: escapeRegex(String(query.search).trim()), $options: 'i' };
    filter.$or = [
      { registrationId: rx },
      { teamName: rx },
      { 'teamLeader.email': rx },
      { 'teamLeader.fullName': rx },
      { 'secondMember.email': rx },
      { transactionId: rx },
    ];
  }
  return filter;
}

// List registrations with search, filter & pagination
router.get('/registrations', async (req, res, next) => {
  try {
    await connectDB();
    const filter = buildFilterQuery(req.query);
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 25)));
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      Registration.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Registration.countDocuments(filter),
    ]);

    const regIds = items.map((r) => r._id);
    const [payments, attendances] = await Promise.all([
      PaymentRecord.find({ registration: { $in: regIds } })
        .select('registration status screenshot verificationMethod reviewedByEmail reviewedAt rejectionReason')
        .lean(),
      Attendance.find({ registration: { $in: regIds } })
        .select('registration checkedInAt checkedInByEmail method')
        .lean(),
    ]);

    const payByReg = new Map(payments.map((p) => [String(p.registration), p]));
    const attByReg = new Map(attendances.map((a) => [String(a.registration), a]));

    const enriched = items.map((r) => ({
      ...r,
      payment: payByReg.get(String(r._id)) || null,
      attendance: attByReg.get(String(r._id)) || null,
    }));

    return res.json({
      success: true,
      items: enriched,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
    });
  } catch (err) {
    return next(err);
  }
});

// Single registration details (full private data, email logs, payment record, QR token)
router.get('/registrations/:id', async (req, res, next) => {
  try {
    await connectDB();
    const idParam = String(req.params.id || '');
    const query = mongoose.isValidObjectId(idParam)
      ? { _id: idParam }
      : { registrationId: idParam.toUpperCase() };

    const reg = await Registration.findOne(query).select('+qrTokenPreview').lean();
    if (!reg) {
      return res.status(404).json({ success: false, message: 'Registration not found.' });
    }

    const [payment, attendance, emails] = await Promise.all([
      PaymentRecord.findOne({ registration: reg._id }).lean(),
      Attendance.findOne({ registration: reg._id }).lean(),
      EmailNotification.find({ registration: reg._id }).sort({ createdAt: -1 }).lean(),
    ]);

    const env = getEnv();
    return res.json({
      success: true,
      registration: {
        ...reg,
        verifyUrl: reg.qrTokenPreview ? `${env.appBaseUrl}/verify/${reg.qrTokenPreview}` : '',
        verifyToken: reg.qrTokenPreview || '',
      },
      payment,
      attendance,
      emails,
    });
  } catch (err) {
    return next(err);
  }
});

// Serve MongoDB-stored payment screenshots ONLY to authenticated admins
router.get('/screenshots/:docId', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.docId)) {
      return res.status(400).json({ success: false, message: 'Invalid screenshot ID.' });
    }
    await connectDB();
    const doc = await PaymentScreenshot.findById(req.params.docId);
    if (!doc) {
      return res.status(404).json({ success: false, message: 'Screenshot not found.' });
    }
    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${doc.registrationId}-payment.png"`);
    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.send(doc.data);
  } catch (err) {
    return next(err);
  }
});

// Verify or Reject payment
router.patch(
  '/registrations/:id/payment',
  requireRole('super_admin', 'admin', 'verifier'),
  async (req, res, next) => {
    try {
      await connectDB();
      const { status, rejectionReason = '', notifyLeader = true } = req.body || {};
      if (!['Verified', 'Rejected', 'Pending Verification'].includes(status)) {
        return res.status(400).json({
          success: false,
          message: 'Status must be Verified, Rejected, or Pending Verification.',
        });
      }

      const idParam = String(req.params.id || '');
      const query = mongoose.isValidObjectId(idParam)
        ? { _id: idParam }
        : { registrationId: idParam.toUpperCase() };

      const reg = await Registration.findOne(query);
      if (!reg) {
        return res.status(404).json({ success: false, message: 'Registration not found.' });
      }

      const cleanReason = sanitizeText(rejectionReason, 500);
      reg.paymentStatus = status;
      reg.registrationStatus =
        status === 'Verified'
          ? 'Confirmed'
          : status === 'Rejected'
            ? 'Rejected'
            : 'Pending Payment Verification';
      await reg.save();

      await PaymentRecord.findOneAndUpdate(
        { registration: reg._id },
        {
          $set: {
            status,
            verificationMethod: 'manual_admin',
            verifiedAmount: status === 'Verified' ? reg.registrationFee : null,
            reviewedBy: req.admin.id,
            reviewedByEmail: req.admin.email,
            reviewedAt: new Date(),
            rejectionReason: status === 'Rejected' ? cleanReason : '',
          },
        }
      );

      let emailResult = null;
      if (notifyLeader && (status === 'Verified' || status === 'Rejected')) {
        emailResult = await sendPaymentStatusUpdateEmail(reg, status, cleanReason);
      }

      return res.json({
        success: true,
        message: `Payment marked as ${status}.`,
        paymentStatus: reg.paymentStatus,
        registrationStatus: reg.registrationStatus,
        emailStatus: emailResult?.status || null,
      });
    } catch (err) {
      return next(err);
    }
  }
);

// Resend organizer & leader emails
router.post('/registrations/:id/resend-email', async (req, res, next) => {
  try {
    await connectDB();
    const idParam = String(req.params.id || '');
    const query = mongoose.isValidObjectId(idParam)
      ? { _id: idParam }
      : { registrationId: idParam.toUpperCase() };

    const reg = await Registration.findOne(query).select('+qrTokenPreview');
    if (!reg) {
      return res.status(404).json({ success: false, message: 'Registration not found.' });
    }

    const settings = await Settings.findOne({ key: 'global' }).lean();
    const env = getEnv();
    const verifyUrl = reg.qrTokenPreview ? `${env.appBaseUrl}/verify/${reg.qrTokenPreview}` : '';
    const result = await sendRegistrationEmails(reg, {
      verifyUrl,
      organizerEmailOverride: settings?.organizerNotificationEmail || env.organizerNotificationEmail,
    });

    return res.json({
      success: true,
      message: 'Email notification resend completed.',
      result: {
        organizer: result.organizer.status,
        leader: result.leader.status,
        organizerError: result.organizer.error || '',
        leaderError: result.leader.error || '',
      },
    });
  } catch (err) {
    return next(err);
  }
});

// Verify QR code & optionally mark attendance (prevents duplicate check-ins!)
router.post('/attendance/check-in', async (req, res, next) => {
  try {
    await connectDB();
    const { identifier = '', method = 'manual_admin', notes = '' } = req.body || {};
    const raw = String(identifier).trim();
    if (!raw) {
      return res.status(400).json({ success: false, message: 'Provide a Registration ID or QR Token.' });
    }

    // Extract token if full verification URL was scanned
    let extractedToken = raw;
    const urlMatch = raw.match(/\/verify\/([a-fA-F0-9]{24,128})/);
    if (urlMatch) {
      extractedToken = urlMatch[1];
    }

    let reg = null;
    if (/^MS27-/i.test(raw)) {
      reg = await Registration.findOne({ registrationId: raw.toUpperCase() }).lean();
    } else if (/^[a-fA-F0-9]{24,128}$/.test(extractedToken)) {
      reg = await Registration.findOne({ qrTokenHash: hashQrToken(extractedToken) }).lean();
    } else {
      reg = await Registration.findOne({ registrationId: raw.toUpperCase() }).lean();
    }

    if (!reg) {
      return res.status(404).json({
        success: false,
        message: 'No matching registration found for this QR code or Registration ID.',
      });
    }

    if (reg.paymentStatus === 'Rejected') {
      return res.status(400).json({
        success: false,
        code: 'PAYMENT_REJECTED',
        message: `Cannot check in ${reg.registrationId}: payment was rejected.`,
      });
    }

    // Prevent duplicate check-ins
    const existing = await Attendance.findOne({ registration: reg._id }).lean();
    if (existing) {
      return res.status(409).json({
        success: false,
        code: 'ALREADY_CHECKED_IN',
        message: `Duplicate check-in prevented: ${reg.registrationId} (${reg.teamName}) already checked in.`,
        attendance: existing,
        registration: {
          registrationId: reg.registrationId,
          teamName: reg.teamName,
          domain: reg.domain,
          teamLeaderName: reg.teamLeader.fullName,
          secondMemberName: reg.secondMember?.fullName || null,
          participantCount: reg.participantCount,
          paymentStatus: reg.paymentStatus,
        },
      });
    }

    const attendance = await Attendance.create({
      registration: reg._id,
      registrationId: reg.registrationId,
      teamName: reg.teamName,
      domain: reg.domain,
      participantCount: reg.participantCount,
      checkedInBy: req.admin.id,
      checkedInByEmail: req.admin.email,
      method: method === 'qr_scan' ? 'qr_scan' : 'manual_admin',
      notes: sanitizeText(notes, 300),
    });

    return res.status(201).json({
      success: true,
      message: `Check-in successful for ${reg.teamName} (${reg.registrationId})!`,
      attendance,
      registration: {
        registrationId: reg.registrationId,
        teamName: reg.teamName,
        domain: reg.domain,
        teamLeaderName: reg.teamLeader.fullName,
        secondMemberName: reg.secondMember?.fullName || null,
        participantCount: reg.participantCount,
        paymentStatus: reg.paymentStatus,
      },
    });
  } catch (err) {
    return next(err);
  }
});

// Export CSV (formula-injection safe)
router.get('/export/csv', async (req, res, next) => {
  try {
    await connectDB();
    const filter = buildFilterQuery(req.query);
    const items = await Registration.find(filter).sort({ createdAt: -1 }).lean();

    const headers = [
      'Registration ID',
      'Team Name',
      'Domain',
      'College',
      'College Category',
      'Department',
      'Year',
      'Leader Name',
      'Leader Email',
      'Leader Mobile',
      'Leader College ID',
      'Second Member Name',
      'Second Member Email',
      'Second Member Mobile',
      'Second Member College ID',
      'Participants',
      'Fee (INR)',
      'Transaction ID',
      'Payment Status',
      'Registration Status',
      'Organizer Email Status',
      'Leader Email Status',
      'Registered At',
    ];

    const rows = items.map((r) =>
      [
        r.registrationId,
        r.teamName,
        r.domain,
        r.collegeName,
        r.collegeCategory,
        r.department,
        r.yearOfStudy,
        r.teamLeader?.fullName,
        r.teamLeader?.email,
        r.teamLeader?.mobile,
        r.teamLeader?.collegeId,
        r.secondMember?.fullName || '',
        r.secondMember?.email || '',
        r.secondMember?.mobile || '',
        r.secondMember?.collegeId || '',
        r.participantCount,
        r.registrationFee,
        r.transactionId,
        r.paymentStatus,
        r.registrationStatus,
        r.emailDeliveryStatus?.organizer?.status || '',
        r.emailDeliveryStatus?.leader?.status || '',
        new Date(r.createdAt).toISOString(),
      ]
        .map(escapeCsvCell)
        .join(',')
    );

    const csv = [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="MIC-STORM-2027-Registrations.csv"');
    return res.send(csv);
  } catch (err) {
    return next(err);
  }
});

// Export Excel (.xlsx)
router.get('/export/excel', async (req, res, next) => {
  try {
    await connectDB();
    const filter = buildFilterQuery(req.query);
    const items = await Registration.find(filter).sort({ createdAt: -1 }).lean();

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'MIC STORM 2027 Platform';
    workbook.created = new Date();
    const sheet = workbook.addWorksheet('Registrations');

    sheet.columns = [
      { header: 'Registration ID', key: 'registrationId', width: 20 },
      { header: 'Team Name', key: 'teamName', width: 22 },
      { header: 'Domain', key: 'domain', width: 22 },
      { header: 'College', key: 'collegeName', width: 28 },
      { header: 'Category', key: 'collegeCategory', width: 15 },
      { header: 'Department', key: 'department', width: 16 },
      { header: 'Year', key: 'yearOfStudy', width: 12 },
      { header: 'Leader Name', key: 'leaderName', width: 22 },
      { header: 'Leader Email', key: 'leaderEmail', width: 26 },
      { header: 'Leader Mobile', key: 'leaderMobile', width: 16 },
      { header: 'Leader College ID', key: 'leaderCollegeId', width: 18 },
      { header: 'Second Member Name', key: 'secondName', width: 22 },
      { header: 'Second Member Email', key: 'secondEmail', width: 26 },
      { header: 'Second Member Mobile', key: 'secondMobile', width: 16 },
      { header: 'Participants', key: 'participantCount', width: 12 },
      { header: 'Fee (INR)', key: 'registrationFee', width: 12 },
      { header: 'Transaction ID', key: 'transactionId', width: 24 },
      { header: 'Payment Status', key: 'paymentStatus', width: 20 },
      { header: 'Reg Status', key: 'registrationStatus', width: 24 },
      { header: 'Registered At', key: 'createdAt', width: 22 },
    ];

    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF07122E' },
    };

    for (const r of items) {
      sheet.addRow({
        registrationId: r.registrationId,
        teamName: r.teamName,
        domain: r.domain,
        collegeName: r.collegeName,
        collegeCategory: r.collegeCategory,
        department: r.department,
        yearOfStudy: r.yearOfStudy,
        leaderName: r.teamLeader?.fullName || '',
        leaderEmail: r.teamLeader?.email || '',
        leaderMobile: r.teamLeader?.mobile || '',
        leaderCollegeId: r.teamLeader?.collegeId || '',
        secondName: r.secondMember?.fullName || '',
        secondEmail: r.secondMember?.email || '',
        secondMobile: r.secondMember?.mobile || '',
        participantCount: r.participantCount,
        registrationFee: r.registrationFee,
        transactionId: r.transactionId,
        paymentStatus: r.paymentStatus,
        registrationStatus: r.registrationStatus,
        createdAt: new Date(r.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
      });
    }

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', 'attachment; filename="MIC-STORM-2027-Registrations.xlsx"');
    await workbook.xlsx.write(res);
    return res.end();
  } catch (err) {
    return next(err);
  }
});

// Admin Settings GET / PUT (super_admin & admin)
router.get('/settings', async (_req, res, next) => {
  try {
    await connectDB();
    let settings = await Settings.findOne({ key: 'global' }).lean();
    if (!settings) {
      const env = getEnv();
      settings = {
        upiId: env.defaultUpiId,
        upiPayeeName: env.defaultUpiPayeeName,
        upiInstructions:
          'Scan the official QR code or pay using the configured UPI ID. Enter your 12-digit UTR / Reference ID and upload the payment screenshot.',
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
    return res.json({ success: true, settings });
  } catch (err) {
    return next(err);
  }
});

router.put('/settings', requireRole('super_admin', 'admin'), async (req, res, next) => {
  try {
    const parsed = settingsUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: parsed.error.issues[0]?.message || 'Invalid settings payload.',
      });
    }

    // Validate QR image data URL if provided
    const update = { ...parsed.data, updatedByEmail: req.admin.email };
    if (update.paymentQrDataUrl && update.paymentQrDataUrl.length > 0) {
      const isValidDataUrl = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(
        update.paymentQrDataUrl
      );
      const isValidHttpsUrl = /^https:\/\/[^\s]+$/.test(update.paymentQrDataUrl);
      if (!isValidDataUrl && !isValidHttpsUrl) {
        return res.status(400).json({
          success: false,
          message: 'Payment QR must be a valid PNG/JPEG/WebP image upload or HTTPS URL.',
        });
      }
    }

    await connectDB();
    const saved = await Settings.findOneAndUpdate(
      { key: 'global' },
      { $set: update, $setOnInsert: { key: 'global' } },
      { new: true, upsert: true }
    ).lean();

    return res.json({
      success: true,
      message: 'Settings saved successfully.',
      settings: saved,
    });
  } catch (err) {
    return next(err);
  }
});

// Recent email delivery audit logs
router.get('/email-logs', async (_req, res, next) => {
  try {
    await connectDB();
    const logs = await EmailNotification.find().sort({ createdAt: -1 }).limit(100).lean();
    return res.json({ success: true, logs });
  } catch (err) {
    return next(err);
  }
});

export default router;
