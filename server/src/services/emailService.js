import nodemailer from 'nodemailer';
import { EVENT_CONSTANTS, getEnv } from '../config/env.js';
import { EmailNotification } from '../models/EmailNotification.js';
import { Registration } from '../models/Registration.js';
import { escapeHtml } from '../utils/security.js';

function isSmtpConfigured(env) {
  return Boolean(env.smtpHost && env.smtpUser && env.smtpPass);
}

function isResendConfigured(env) {
  return Boolean(env.resendApiKey && env.smtpFromEmail);
}

function getActiveEmailProvider(env) {
  if (env.emailProvider === 'resend' && isResendConfigured(env)) return 'resend';
  if (isSmtpConfigured(env)) return 'smtp';
  if (isResendConfigured(env)) return 'resend';
  return 'unconfigured';
}

function buildOrganizerEmailHtml(reg) {
  const registeredAt = new Date(reg.createdAt || Date.now()).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'full',
    timeStyle: 'medium',
  });

  const secondMemberBlock = reg.hasSecondMember && reg.secondMember
    ? `
      <tr><td colspan="2" style="padding:12px 0 6px;color:#00b4ff;font-weight:700;font-size:13px;border-top:1px solid #162a5a;">SECOND MEMBER DETAILS</td></tr>
      <tr><td style="padding:5px 0;color:#94a3b8;">Full Name</td><td style="padding:5px 0;color:#f8fafc;font-weight:600;">${escapeHtml(reg.secondMember.fullName)}</td></tr>
      <tr><td style="padding:5px 0;color:#94a3b8;">Email</td><td style="padding:5px 0;color:#f8fafc;">${escapeHtml(reg.secondMember.email)}</td></tr>
      <tr><td style="padding:5px 0;color:#94a3b8;">Mobile</td><td style="padding:5px 0;color:#f8fafc;">${escapeHtml(reg.secondMember.mobile)}</td></tr>
      <tr><td style="padding:5px 0;color:#94a3b8;">College ID</td><td style="padding:5px 0;color:#f8fafc;">${escapeHtml(reg.secondMember.collegeId || 'Not provided')}</td></tr>
    `
    : `
      <tr><td style="padding:8px 0;color:#94a3b8;border-top:1px solid #162a5a;">Second Member</td><td style="padding:8px 0;color:#cbd5e1;border-top:1px solid #162a5a;">Individual Registration (1 Participant)</td></tr>
    `;

  return `
  <div style="font-family:Inter,Arial,sans-serif;background:#040b1f;color:#f8fafc;padding:28px;border-radius:12px;max-width:640px;margin:0 auto;border:1px solid #0e2d68;">
    <div style="border-bottom:2px solid #00b4ff;padding-bottom:14px;margin-bottom:20px;">
      <p style="margin:0;color:#ff9500;font-size:11px;letter-spacing:2px;font-weight:700;">${escapeHtml(EVENT_CONSTANTS.COLLEGE)} × ${escapeHtml(EVENT_CONSTANTS.PARTNER)}</p>
      <h1 style="margin:6px 0 0;font-size:22px;color:#ffffff;">New ${escapeHtml(EVENT_CONSTANTS.EVENT_NAME)} Registration</h1>
      <p style="margin:6px 0 0;color:#38d2ff;font-family:monospace;font-size:15px;">ID: ${escapeHtml(reg.registrationId)}</p>
    </div>
    <table style="width:100%;border-collapse:collapse;font-size:14px;">
      <tr><td style="padding:5px 0;color:#94a3b8;width:40%;">Registration ID</td><td style="padding:5px 0;color:#ffd60a;font-weight:700;font-family:monospace;">${escapeHtml(reg.registrationId)}</td></tr>
      <tr><td style="padding:5px 0;color:#94a3b8;">Team Name</td><td style="padding:5px 0;color:#f8fafc;font-weight:600;">${escapeHtml(reg.teamName)}</td></tr>
      <tr><td style="padding:5px 0;color:#94a3b8;">College Name</td><td style="padding:5px 0;color:#f8fafc;">${escapeHtml(reg.collegeName)} (${escapeHtml(reg.collegeCategory)})</td></tr>
      <tr><td style="padding:5px 0;color:#94a3b8;">Department</td><td style="padding:5px 0;color:#f8fafc;">${escapeHtml(reg.department)} • ${escapeHtml(reg.yearOfStudy)}</td></tr>
      <tr><td style="padding:5px 0;color:#94a3b8;">Selected Domain</td><td style="padding:5px 0;color:#38d2ff;font-weight:700;">${escapeHtml(reg.domain)}</td></tr>
      <tr><td colspan="2" style="padding:12px 0 6px;color:#00b4ff;font-weight:700;font-size:13px;border-top:1px solid #162a5a;">TEAM LEADER DETAILS</td></tr>
      <tr><td style="padding:5px 0;color:#94a3b8;">Full Name</td><td style="padding:5px 0;color:#f8fafc;font-weight:600;">${escapeHtml(reg.teamLeader.fullName)}</td></tr>
      <tr><td style="padding:5px 0;color:#94a3b8;">Email</td><td style="padding:5px 0;color:#f8fafc;">${escapeHtml(reg.teamLeader.email)}</td></tr>
      <tr><td style="padding:5px 0;color:#94a3b8;">Mobile</td><td style="padding:5px 0;color:#f8fafc;">${escapeHtml(reg.teamLeader.mobile)}</td></tr>
      <tr><td style="padding:5px 0;color:#94a3b8;">College ID</td><td style="padding:5px 0;color:#f8fafc;">${escapeHtml(reg.teamLeader.collegeId || 'Not provided')}</td></tr>
      ${secondMemberBlock}
      <tr><td colspan="2" style="padding:12px 0 6px;color:#ff9500;font-weight:700;font-size:13px;border-top:1px solid #162a5a;">PAYMENT & SUMMARY</td></tr>
      <tr><td style="padding:5px 0;color:#94a3b8;">Number of Participants</td><td style="padding:5px 0;color:#f8fafc;font-weight:600;">${reg.participantCount}</td></tr>
      <tr><td style="padding:5px 0;color:#94a3b8;">Registration Fee</td><td style="padding:5px 0;color:#ffd60a;font-weight:700;">₹${reg.registrationFee}</td></tr>
      <tr><td style="padding:5px 0;color:#94a3b8;">Transaction ID</td><td style="padding:5px 0;color:#f8fafc;font-family:monospace;">${escapeHtml(reg.transactionId)}</td></tr>
      <tr><td style="padding:5px 0;color:#94a3b8;">Payment Status</td><td style="padding:5px 0;color:#fbbf24;font-weight:700;">${escapeHtml(reg.paymentStatus)}</td></tr>
      <tr><td style="padding:5px 0;color:#94a3b8;">Registered At (IST)</td><td style="padding:5px 0;color:#cbd5e1;">${escapeHtml(registeredAt)}</td></tr>
    </table>
    <p style="margin-top:22px;font-size:12px;color:#64748b;border-top:1px solid #162a5a;padding-top:12px;">
      Review the payment screenshot and verify or reject this payment inside the authenticated MIC STORM 2027 Admin Dashboard.
    </p>
  </div>`;
}

function buildLeaderEmailHtml(reg, verifyUrl) {
  return `
  <div style="font-family:Inter,Arial,sans-serif;background:#040b1f;color:#f8fafc;padding:28px;border-radius:12px;max-width:620px;margin:0 auto;border:1px solid #0e2d68;">
    <div style="border-bottom:2px solid #ff6b00;padding-bottom:14px;margin-bottom:20px;">
      <p style="margin:0;color:#38d2ff;font-size:11px;letter-spacing:2px;font-weight:700;">${escapeHtml(EVENT_CONSTANTS.MAIN_TAGLINE)}</p>
      <h1 style="margin:6px 0 0;font-size:22px;color:#ffffff;">Application Received — ${escapeHtml(EVENT_CONSTANTS.EVENT_NAME)}</h1>
      <p style="margin:6px 0 0;color:#ffd60a;font-family:monospace;font-size:15px;">Registration ID: ${escapeHtml(reg.registrationId)}</p>
    </div>
    <p style="font-size:14px;color:#cbd5e1;line-height:1.6;">
      Hi <strong>${escapeHtml(reg.teamLeader.fullName)}</strong>,<br/>
      Thank you for registering team <strong>${escapeHtml(reg.teamName)}</strong> for <strong>${escapeHtml(EVENT_CONSTANTS.EVENT_NAME)}</strong> organized by ${escapeHtml(EVENT_CONSTANTS.COLLEGE)} in association with ${escapeHtml(EVENT_CONSTANTS.PARTNER)}.
    </p>
    <table style="width:100%;border-collapse:collapse;font-size:14px;margin:16px 0;background:#07122e;border-radius:8px;">
      <tr><td style="padding:8px 14px;color:#94a3b8;">Domain</td><td style="padding:8px 14px;color:#38d2ff;font-weight:600;">${escapeHtml(reg.domain)}</td></tr>
      <tr><td style="padding:8px 14px;color:#94a3b8;">Participants</td><td style="padding:8px 14px;color:#f8fafc;">${reg.participantCount} (${reg.hasSecondMember && reg.secondMember ? `${escapeHtml(reg.teamLeader.fullName)} & ${escapeHtml(reg.secondMember.fullName)}` : escapeHtml(reg.teamLeader.fullName)})</td></tr>
      <tr><td style="padding:8px 14px;color:#94a3b8;">Registration Fee</td><td style="padding:8px 14px;color:#ffd60a;font-weight:700;">₹${reg.registrationFee}</td></tr>
      <tr><td style="padding:8px 14px;color:#94a3b8;">Transaction Ref</td><td style="padding:8px 14px;color:#f8fafc;font-family:monospace;">${escapeHtml(reg.transactionId)}</td></tr>
      <tr><td style="padding:8px 14px;color:#94a3b8;">Payment Status</td><td style="padding:8px 14px;color:#fbbf24;font-weight:700;">${escapeHtml(reg.paymentStatus)}</td></tr>
      <tr><td style="padding:8px 14px;color:#94a3b8;">Venue</td><td style="padding:8px 14px;color:#cbd5e1;">${escapeHtml(EVENT_CONSTANTS.VENUE)}</td></tr>
      <tr><td style="padding:8px 14px;color:#94a3b8;">Event Timing</td><td style="padding:8px 14px;color:#cbd5e1;">${escapeHtml(EVENT_CONSTANTS.EVENT_TIMING)} (${EVENT_CONSTANTS.DURATION_HOURS} Hours)</td></tr>
    </table>
    <div style="background:#0b1a40;border:1px solid #00b4ff;border-radius:8px;padding:12px 16px;margin:18px 0;font-size:13px;color:#e2e8f0;">
      <strong>Payment Verification Notice:</strong> Your registration is saved securely. If your payment status is <em>Pending Verification</em>, our organizing team will verify your transaction reference and screenshot shortly.
    </div>
    ${verifyUrl ? `<p style="text-align:center;margin:22px 0;"><a href="${escapeHtml(verifyUrl)}" style="display:inline-block;background:linear-gradient(90deg,#0088d6,#00b4ff);color:#020612;text-decoration:none;font-weight:700;padding:12px 24px;border-radius:8px;">Open Verification Pass</a></p>` : ''}
    <p style="font-size:12px;color:#94a3b8;border-top:1px solid #162a5a;padding-top:12px;">
      Need help? Contact Student Coordinators:<br/>
      B. Mahesh – 8341457479 | B. Pavan – 9347805071
    </p>
  </div>`;
}

function buildPlainTextSummary(reg, isOrganizer) {
  const lines = [
    `${EVENT_CONSTANTS.EVENT_NAME} — ${EVENT_CONSTANTS.MAIN_TAGLINE}`,
    isOrganizer ? 'NEW REGISTRATION NOTIFICATION' : 'REGISTRATION CONFIRMATION',
    `Registration ID: ${reg.registrationId}`,
    `Team Name: ${reg.teamName}`,
    `College: ${reg.collegeName} (${reg.collegeCategory})`,
    `Department: ${reg.department} | Year: ${reg.yearOfStudy}`,
    `Selected Domain: ${reg.domain}`,
    `Team Leader: ${reg.teamLeader.fullName} | ${reg.teamLeader.email} | ${reg.teamLeader.mobile}${reg.teamLeader.collegeId ? ` | ID: ${reg.teamLeader.collegeId}` : ''}`,
    reg.hasSecondMember && reg.secondMember
      ? `Second Member: ${reg.secondMember.fullName} | ${reg.secondMember.email} | ${reg.secondMember.mobile}${reg.secondMember.collegeId ? ` | ID: ${reg.secondMember.collegeId}` : ''}`
      : 'Second Member: None (Individual Registration)',
    `Participants: ${reg.participantCount}`,
    `Registration Fee: ₹${reg.registrationFee}`,
    `Transaction ID: ${reg.transactionId}`,
    `Payment Status: ${reg.paymentStatus}`,
    `Registered At: ${new Date(reg.createdAt || Date.now()).toISOString()}`,
  ];
  return lines.join('\n');
}

async function sendViaProvider({ provider, env, to, subject, html, text }) {
  if (provider === 'resend') {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: `${env.smtpFromName} <${env.smtpFromEmail}>`,
        to: [to],
        subject,
        html,
        text,
      }),
    });
    if (!resp.ok) {
      const body = await resp.text().catch(() => '');
      throw new Error(`Resend HTTP ${resp.status}: ${body.slice(0, 240)}`);
    }
    const data = await resp.json();
    return { messageId: data.id || '' };
  }

  const transporter = nodemailer.createTransport({
    host: env.smtpHost,
    port: env.smtpPort,
    secure: env.smtpSecure,
    auth: {
      user: env.smtpUser,
      pass: env.smtpPass,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });

  const info = await transporter.sendMail({
    from: `"${env.smtpFromName}" <${env.smtpFromEmail || env.smtpUser}>`,
    to,
    subject,
    html,
    text,
  });

  return { messageId: info.messageId || '' };
}

async function sendWithRetry({
  registration,
  recipientType,
  to,
  subject,
  html,
  text,
  maxAttempts = 2,
  env,
}) {
  const provider = getActiveEmailProvider(env);
  const log = await EmailNotification.create({
    registration: registration._id,
    registrationId: registration.registrationId,
    recipientType,
    to,
    subject,
    provider,
    status: provider === 'unconfigured' ? 'Skipped' : 'Pending',
    attempts: 0,
    lastError:
      provider === 'unconfigured'
        ? 'Email service credentials (SMTP_* or RESEND_API_KEY) are not configured on the server.'
        : '',
  });

  if (provider === 'unconfigured') {
    return { status: 'Skipped', error: log.lastError, logId: log._id };
  }

  let lastError = '';
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      log.attempts = attempt;
      const result = await sendViaProvider({ provider, env, to, subject, html, text });
      log.status = 'Sent';
      log.messageId = result.messageId || '';
      log.sentAt = new Date();
      log.lastError = '';
      await log.save();
      return { status: 'Sent', messageId: log.messageId, logId: log._id };
    } catch (err) {
      lastError = String(err?.message || err).slice(0, 500);
      log.lastError = lastError;
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 400 * attempt));
      }
    }
  }

  log.status = 'Failed';
  await log.save();
  return { status: 'Failed', error: lastError, logId: log._id };
}

/**
 * Sends both organizer notification email and team leader confirmation email.
 * NEVER throws — failures are logged in `email_notifications` and reflected on the
 * registration record so registration data is NEVER lost due to email issues.
 */
export async function sendRegistrationEmails(registration, { verifyUrl = '', organizerEmailOverride = '' } = {}) {
  const env = getEnv();
  const organizerTo = (organizerEmailOverride || env.organizerNotificationEmail || EVENT_CONSTANTS.ORGANIZER_EMAIL_DEFAULT).trim();
  const organizerSubject = `New MIC STORM 2027 Registration – ${registration.registrationId}`;
  const leaderSubject = `MIC STORM 2027 Application Received – ${registration.registrationId}`;

  const [organizerResult, leaderResult] = await Promise.all([
    sendWithRetry({
      registration,
      recipientType: 'organizer',
      to: organizerTo,
      subject: organizerSubject,
      html: buildOrganizerEmailHtml(registration),
      text: buildPlainTextSummary(registration, true),
      maxAttempts: 2,
      env,
    }),
    sendWithRetry({
      registration,
      recipientType: 'leader',
      to: registration.teamLeader.email,
      subject: leaderSubject,
      html: buildLeaderEmailHtml(registration, verifyUrl),
      text: buildPlainTextSummary(registration, false),
      maxAttempts: 2,
      env,
    }),
  ]);

  await Registration.findByIdAndUpdate(registration._id, {
    $set: {
      'emailDeliveryStatus.organizer.status': organizerResult.status,
      'emailDeliveryStatus.organizer.sentAt': organizerResult.status === 'Sent' ? new Date() : null,
      'emailDeliveryStatus.organizer.lastError': organizerResult.error || '',
      'emailDeliveryStatus.leader.status': leaderResult.status,
      'emailDeliveryStatus.leader.sentAt': leaderResult.status === 'Sent' ? new Date() : null,
      'emailDeliveryStatus.leader.lastError': leaderResult.error || '',
    },
  });

  return { organizer: organizerResult, leader: leaderResult };
}

export async function sendPaymentStatusUpdateEmail(registration, newStatus, reason = '') {
  const env = getEnv();
  const subject = `MIC STORM 2027 Payment ${newStatus} – ${registration.registrationId}`;
  const statusColor = newStatus === 'Verified' ? '#22c55e' : '#ef4444';
  const html = `
  <div style="font-family:Inter,Arial,sans-serif;background:#040b1f;color:#f8fafc;padding:28px;border-radius:12px;max-width:600px;margin:0 auto;border:1px solid #0e2d68;">
    <h2 style="margin:0 0 8px;color:#ffffff;">Payment Status Updated</h2>
    <p style="color:#38d2ff;font-family:monospace;margin:0 0 16px;">${escapeHtml(registration.registrationId)} — ${escapeHtml(registration.teamName)}</p>
    <p style="font-size:15px;">Your payment status is now: <strong style="color:${statusColor};">${escapeHtml(newStatus)}</strong></p>
    ${reason ? `<p style="background:#07122e;padding:12px;border-radius:8px;color:#fca5a5;"><strong>Note:</strong> ${escapeHtml(reason)}</p>` : ''}
    <p style="font-size:13px;color:#94a3b8;margin-top:20px;">For assistance, contact B. Mahesh (8341457479) or B. Pavan (9347805071).</p>
  </div>`;

  return sendWithRetry({
    registration,
    recipientType: 'payment_update',
    to: registration.teamLeader.email,
    subject,
    html,
    text: `MIC STORM 2027 (${registration.registrationId}) - Payment status updated to ${newStatus}.${reason ? ` Reason: ${reason}` : ''}`,
    maxAttempts: 2,
    env,
  });
}
