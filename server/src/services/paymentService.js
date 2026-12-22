import { getEnv } from '../config/env.js';
import { PaymentRecord } from '../models/PaymentRecord.js';
import { Registration } from '../models/Registration.js';
import { normalizeTransactionId, validateTransactionIdFormat } from '../utils/validation.js';

/**
 * Checks if a transaction ID already exists in DB (Registration or PaymentRecord).
 */
export async function checkDuplicateTransactionId(transactionId) {
  const normalized = normalizeTransactionId(transactionId);
  const [existingReg, existingPay] = await Promise.all([
    Registration.findOne({ transactionId: normalized }).select('_id registrationId').lean(),
    PaymentRecord.findOne({ transactionId: normalized }).select('_id registrationId').lean(),
  ]);
  return Boolean(existingReg || existingPay);
}

/**
 * Verifies a payment against configured payment gateway APIs when available.
 * IMPORTANT SECURITY RULE:
 *   - NEVER claims a manual UPI transaction is genuine merely because a user typed an ID or uploaded a screenshot.
 *   - Only marks status as 'Verified' when an authoritative server-side gateway API confirms
 *     BOTH captured/success status AND exact amount match!
 *   - Otherwise keeps status as 'Pending Verification' for authenticated admin review.
 */
export async function verifyPaymentWithProvider({
  transactionId,
  expectedAmount,
  currency = 'INR',
  provider = 'manual_upi',
}) {
  const env = getEnv();
  const effectiveProvider = (provider || env.paymentVerificationProvider || 'manual_upi').toLowerCase();
  const formatCheck = validateTransactionIdFormat(transactionId, effectiveProvider);

  if (!formatCheck.valid) {
    return {
      ok: false,
      status: 'Rejected',
      verificationMethod: 'pending',
      verifiedAmount: null,
      provider: effectiveProvider,
      reason: formatCheck.reason,
      summary: formatCheck.reason,
    };
  }

  const normalizedId = formatCheck.normalizedId;

  // Razorpay server-side verification
  if (effectiveProvider === 'razorpay' && env.razorpayKeyId && env.razorpayKeySecret) {
    try {
      const auth = Buffer.from(`${env.razorpayKeyId}:${env.razorpayKeySecret}`).toString('base64');
      const resp = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(normalizedId)}`, {
        headers: { Authorization: `Basic ${auth}` },
      });
      if (!resp.ok) {
        return {
          ok: true,
          status: 'Pending Verification',
          verificationMethod: 'pending',
          verifiedAmount: null,
          provider: 'razorpay',
          summary: `Razorpay API returned HTTP ${resp.status}. Queued for manual admin verification.`,
        };
      }
      const payment = await resp.json();
      const paidInr = Number(payment.amount || 0) / 100;
      const isCaptured = payment.status === 'captured' && payment.currency === currency;

      if (isCaptured && paidInr === expectedAmount) {
        return {
          ok: true,
          status: 'Verified',
          verificationMethod: 'provider_api',
          verifiedAmount: paidInr,
          provider: 'razorpay',
          summary: `Verified via Razorpay API: status=${payment.status}, amount=₹${paidInr}.`,
        };
      }
      if (isCaptured && paidInr !== expectedAmount) {
        return {
          ok: false,
          status: 'Rejected',
          verificationMethod: 'provider_api',
          verifiedAmount: paidInr,
          provider: 'razorpay',
          reason: `Amount mismatch: expected ₹${expectedAmount}, but payment captured ₹${paidInr}.`,
          summary: `Razorpay amount mismatch: expected ₹${expectedAmount}, got ₹${paidInr}.`,
        };
      }
      return {
        ok: true,
        status: 'Pending Verification',
        verificationMethod: 'provider_api',
        verifiedAmount: paidInr || null,
        provider: 'razorpay',
        summary: `Razorpay payment status is "${payment.status}". Awaiting admin verification.`,
      };
    } catch (error) {
      return {
        ok: true,
        status: 'Pending Verification',
        verificationMethod: 'pending',
        verifiedAmount: null,
        provider: 'razorpay',
        summary: `Razorpay verification temporarily unavailable (${error.message}). Queued for manual review.`,
      };
    }
  }

  // Cashfree server-side verification
  if (effectiveProvider === 'cashfree' && env.cashfreeClientId && env.cashfreeClientSecret) {
    try {
      const host = env.cashfreeEnv === 'sandbox' ? 'https://sandbox.cashfree.com' : 'https://api.cashfree.com';
      const resp = await fetch(`${host}/pg/orders/${encodeURIComponent(normalizedId)}`, {
        headers: {
          'x-client-id': env.cashfreeClientId,
          'x-client-secret': env.cashfreeClientSecret,
          'x-api-version': '2023-08-01',
        },
      });
      if (!resp.ok) {
        return {
          ok: true,
          status: 'Pending Verification',
          verificationMethod: 'pending',
          verifiedAmount: null,
          provider: 'cashfree',
          summary: `Cashfree API returned HTTP ${resp.status}. Queued for manual admin verification.`,
        };
      }
      const order = await resp.json();
      const paidInr = Number(order.order_amount || 0);
      if (order.order_status === 'PAID' && order.order_currency === currency && paidInr === expectedAmount) {
        return {
          ok: true,
          status: 'Verified',
          verificationMethod: 'provider_api',
          verifiedAmount: paidInr,
          provider: 'cashfree',
          summary: `Verified via Cashfree API: status=PAID, amount=₹${paidInr}.`,
        };
      }
      if (order.order_status === 'PAID' && paidInr !== expectedAmount) {
        return {
          ok: false,
          status: 'Rejected',
          verificationMethod: 'provider_api',
          verifiedAmount: paidInr,
          provider: 'cashfree',
          reason: `Amount mismatch: expected ₹${expectedAmount}, received ₹${paidInr}.`,
          summary: `Cashfree amount mismatch: expected ₹${expectedAmount}, received ₹${paidInr}.`,
        };
      }
      return {
        ok: true,
        status: 'Pending Verification',
        verificationMethod: 'provider_api',
        verifiedAmount: paidInr || null,
        provider: 'cashfree',
        summary: `Cashfree order status is "${order.order_status}". Awaiting admin verification.`,
      };
    } catch (error) {
      return {
        ok: true,
        status: 'Pending Verification',
        verificationMethod: 'pending',
        verifiedAmount: null,
        provider: 'cashfree',
        summary: `Cashfree verification temporarily unavailable (${error.message}). Queued for manual review.`,
      };
    }
  }

  // Manual UPI (no automated bank verification API connected):
  // Always keep status as "Pending Verification" until an authenticated admin verifies it!
  return {
    ok: true,
    status: 'Pending Verification',
    verificationMethod: 'pending',
    verifiedAmount: null,
    provider: effectiveProvider === 'razorpay' || effectiveProvider === 'cashfree' ? effectiveProvider : 'manual_upi',
    summary:
      'Transaction ID format validated and uniqueness verified. Automated provider verification is unavailable; awaiting manual admin verification.',
  };
}
