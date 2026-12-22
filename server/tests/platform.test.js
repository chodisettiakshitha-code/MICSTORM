import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import app from '../src/app.js';
import { verifyPaymentWithProvider } from '../src/services/paymentService.js';
import { createRegistrationQr } from '../src/services/qrService.js';
import {
  escapeCsvCell,
  hashPassword,
  hashQrToken,
  signAdminToken,
  verifyAdminToken,
  verifyPassword,
} from '../src/utils/security.js';
import {
  validateImageMagicBytes,
  validateRegistrationPayload,
  validateTransactionIdFormat,
} from '../src/utils/validation.js';

const baseLeader = {
  fullName: 'Aarav Reddy',
  email: 'aarav.reddy@example.edu',
  mobile: '9876543210',
  collegeId: '22MIC001',
};

const baseSecond = {
  fullName: 'Divya Sharma',
  email: 'divya.sharma@example.edu',
  mobile: '9123456789',
  collegeId: '22MIC002',
};

test('Test 1: Single participant registration calculates ₹200 and ignores tampered client fee', () => {
  const res = validateRegistrationPayload({
    teamName: 'Solo Storm',
    collegeName: 'MIC College of Technology',
    collegeCategory: 'MIC College',
    department: 'CSE',
    yearOfStudy: '3rd Year',
    domain: 'AI / ML',
    teamLeader: baseLeader,
    hasSecondMember: false,
    // Attempt to spoof fee & pass stray secondMember
    registrationFee: 1,
    participantCount: 99,
    secondMember: { fullName: 'Ghost' },
    transactionId: '435612345678',
    paymentProvider: 'manual_upi',
  });

  assert.equal(res.ok, true);
  assert.equal(res.data.participantCount, 1);
  assert.equal(res.data.registrationFee, 200);
  assert.equal(res.data.hasSecondMember, false);
  assert.equal(res.data.secondMember, null);
  assert.equal(res.data.transactionId, '435612345678');
});

test('Test 2: Two-member registration validates both members and calculates ₹400', () => {
  const res = validateRegistrationPayload({
    teamName: 'Twin Voltage',
    collegeName: 'VIT AP',
    collegeCategory: 'Other College',
    department: 'IT',
    yearOfStudy: '4th Year',
    domain: 'Cybersecurity',
    teamLeader: baseLeader,
    hasSecondMember: true,
    secondMember: baseSecond,
    registrationFee: 200, // tampered fee must be overridden to 400
    transactionId: 'T2601151234567890',
    paymentProvider: 'manual_upi',
  });

  assert.equal(res.ok, true);
  assert.equal(res.data.participantCount, 2);
  assert.equal(res.data.registrationFee, 400);
  assert.equal(res.data.secondMember.fullName, 'Divya Sharma');
  assert.equal(res.data.secondMember.email, 'divya.sharma@example.edu');
});

test('Test 2b: Two-member registration rejects missing second member details or duplicate email', () => {
  const missing = validateRegistrationPayload({
    teamName: 'Broken Duo',
    collegeName: 'MIC College',
    collegeCategory: 'MIC College',
    department: 'ECE',
    yearOfStudy: '2nd Year',
    domain: 'Blockchain',
    teamLeader: baseLeader,
    hasSecondMember: true,
    secondMember: { fullName: '', email: 'bad', mobile: '123' },
    transactionId: '435612345678',
  });
  assert.equal(missing.ok, false);

  const dupEmail = validateRegistrationPayload({
    teamName: 'Dup Email Duo',
    collegeName: 'MIC College',
    collegeCategory: 'MIC College',
    department: 'CSE',
    yearOfStudy: '2nd Year',
    domain: 'Emerging Technologies',
    teamLeader: baseLeader,
    hasSecondMember: true,
    secondMember: { ...baseSecond, email: baseLeader.email },
    transactionId: '435612345678',
  });
  assert.equal(dupEmail.ok, false);
});

test('Test 3/4: Transaction ID format validation & honest unverified payment status', async () => {
  assert.equal(validateTransactionIdFormat('', 'manual_upi').valid, false);
  assert.equal(validateTransactionIdFormat('TEST', 'manual_upi').valid, false);
  assert.equal(validateTransactionIdFormat('12345678', 'manual_upi').valid, false);
  assert.equal(validateTransactionIdFormat('435612345678', 'manual_upi').valid, true);
  assert.equal(validateTransactionIdFormat('bad_id', 'razorpay').valid, false);
  assert.equal(validateTransactionIdFormat('pay_P9xAbCdEf12345', 'razorpay').valid, true);

  // Manual UPI without gateway verification API must NEVER claim Verified!
  const check = await verifyPaymentWithProvider({
    transactionId: '435612345678',
    expectedAmount: 200,
    provider: 'manual_upi',
  });
  assert.equal(check.ok, true);
  assert.equal(check.status, 'Pending Verification');

  // Junk UTR rejected outright
  const junk = await verifyPaymentWithProvider({
    transactionId: 'FAKE12345678',
    expectedAmount: 200,
    provider: 'manual_upi',
  });
  assert.equal(junk.ok, false);
  assert.equal(junk.status, 'Rejected');
});

test('Test 5/6: Unique QR generation embeds NO PII and produces valid PNG data URL', async () => {
  const qr1 = await createRegistrationQr('MS27-1001-ABCD', 'https://micstorm.vercel.app');
  const qr2 = await createRegistrationQr('MS27-1001-ABCD', 'https://micstorm.vercel.app');

  assert.notEqual(qr1.token, qr2.token, 'Every generated QR token must be unique');
  assert.ok(qr1.verifyUrl.startsWith('https://micstorm.vercel.app/verify/'));
  assert.ok(qr1.qrCodeDataUrl.startsWith('data:image/png;base64,'));
  assert.equal(qr1.tokenHash, hashQrToken(qr1.token));

  // Verify no personal info or transaction ID leaks into token or URL
  assert.equal(qr1.verifyUrl.includes('@'), false);
  assert.equal(qr1.verifyUrl.includes('9876543210'), false);
  assert.equal(qr1.verifyUrl.includes('435612345678'), false);
});

test('Security: Image magic byte validation rejects spoofed files', () => {
  const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const validJpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const fakeScript = Buffer.from('<?php echo "evil"; ?>');

  assert.equal(validateImageMagicBytes(validPng, 'image/png'), true);
  assert.equal(validateImageMagicBytes(validJpg, 'image/jpeg'), true);
  assert.equal(validateImageMagicBytes(fakeScript, 'image/png'), false);
  assert.equal(validateImageMagicBytes(fakeScript, 'image/jpeg'), false);
});

test('Security: Admin password hashing, JWT sign/verify, and CSV formula neutralization', async () => {
  const hash = await hashPassword('StrongPass@2027!');
  assert.notEqual(hash, 'StrongPass@2027!');
  assert.equal(await verifyPassword('StrongPass@2027!', hash), true);
  assert.equal(await verifyPassword('WrongPassword!', hash), false);

  const token = signAdminToken({
    _id: '675f1f77bcf86cd799439011',
    email: 'admin@micstorm.edu',
    role: 'super_admin',
    name: 'Admin',
  });
  const payload = verifyAdminToken(token);
  assert.equal(payload.email, 'admin@micstorm.edu');
  assert.equal(payload.role, 'super_admin');

  assert.equal(escapeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(escapeCsvCell('+1+2'), "'+1+2");
  assert.equal(escapeCsvCell('Normal Team'), 'Normal Team');
});

test('Test 7/8: Express API routes mount properly & protect admin endpoints', async () => {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // Health endpoint
    const healthResp = await fetch(`${base}/api/health`);
    assert.equal(healthResp.status, 200);
    const healthJson = await healthResp.json();
    assert.equal(healthJson.success, true);
    assert.equal(healthJson.service, 'MIC STORM 2027 API');

    // Public config endpoint
    const configResp = await fetch(`${base}/api/config`);
    assert.equal(configResp.status, 200);
    const configJson = await configResp.json();
    assert.equal(configJson.event.name, 'MIC STORM 2027');
    assert.equal(configJson.event.feePerPerson, 200);
    assert.equal(configJson.event.domains.length, 4);

    // Protected admin endpoints MUST reject unauthenticated requests
    const statsResp = await fetch(`${base}/api/admin/stats`);
    assert.equal(statsResp.status, 401);

    const regsResp = await fetch(`${base}/api/admin/registrations`);
    assert.equal(regsResp.status, 401);

    const settingsResp = await fetch(`${base}/api/admin/settings`);
    assert.equal(settingsResp.status, 401);

    // Unknown API route returns clean 404 JSON
    const nfResp = await fetch(`${base}/api/nonexistent-endpoint`);
    assert.equal(nfResp.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
