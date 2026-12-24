import logging
from urllib.parse import quote

import requests

from backend.config.database import DatabaseClient
from backend.config.settings import get_env
from backend.utils.validation import normalize_transaction_id, validate_transaction_id_format

logger = logging.getLogger("micstorm.payment")


def check_duplicate_transaction_id(db: DatabaseClient, transaction_id: str) -> bool:
    norm = normalize_transaction_id(transaction_id)
    if db.fetch_one("SELECT id FROM registrations WHERE transaction_id = ?", (norm,)):
        return True
    if db.fetch_one("SELECT id FROM payment_records WHERE transaction_id = ?", (norm,)):
        return True
    return False


def verify_payment_with_provider(
    transaction_id: str,
    expected_amount: int,
    currency: str = "INR",
    provider: str = "manual_upi",
) -> dict:
    """
    Honest server-side payment verification:
      - NEVER marks manual UPI as 'Verified' just because a user typed an ID or uploaded a screenshot.
      - Only returns 'Verified' when an authoritative gateway API confirms BOTH captured/PAID status AND exact amount.
      - Otherwise keeps status as 'Pending Verification' for authenticated admin review.
    """
    env = get_env()
    effective_provider = (provider or env["payment_verification_provider"] or "manual_upi").lower()
    fmt = validate_transaction_id_format(transaction_id, effective_provider)

    if not fmt["valid"]:
        return {
            "ok": False,
            "status": "Rejected",
            "verificationMethod": "pending",
            "verifiedAmount": None,
            "provider": effective_provider,
            "reason": fmt["reason"],
            "summary": fmt["reason"],
        }

    norm_id = fmt["normalizedId"]

    # Razorpay API verification
    if effective_provider == "razorpay" and env["razorpay_key_id"] and env["razorpay_key_secret"]:
        try:
            resp = requests.get(
                f"https://api.razorpay.com/v1/payments/{quote(norm_id, safe='')}",
                auth=(env["razorpay_key_id"], env["razorpay_key_secret"]),
                timeout=12,
            )
            if not resp.ok:
                return {
                    "ok": True,
                    "status": "Pending Verification",
                    "verificationMethod": "pending",
                    "verifiedAmount": None,
                    "provider": "razorpay",
                    "summary": f"Razorpay API returned HTTP {resp.status_code}. Queued for manual admin verification.",
                }
            payment = resp.json()
            paid_inr = float(payment.get("amount", 0)) / 100.0
            is_captured = payment.get("status") == "captured" and payment.get("currency") == currency
            if is_captured and paid_inr == expected_amount:
                return {
                    "ok": True,
                    "status": "Verified",
                    "verificationMethod": "provider_api",
                    "verifiedAmount": int(paid_inr),
                    "provider": "razorpay",
                    "summary": f"Verified via Razorpay API: status=captured, amount=₹{int(paid_inr)}.",
                }
            if is_captured and paid_inr != expected_amount:
                return {
                    "ok": False,
                    "status": "Rejected",
                    "verificationMethod": "provider_api",
                    "verifiedAmount": paid_inr,
                    "provider": "razorpay",
                    "reason": f"Amount mismatch: expected ₹{expected_amount}, captured ₹{paid_inr}.",
                    "summary": f"Razorpay amount mismatch: expected ₹{expected_amount}, got ₹{paid_inr}.",
                }
            return {
                "ok": True,
                "status": "Pending Verification",
                "verificationMethod": "provider_api",
                "verifiedAmount": paid_inr or None,
                "provider": "razorpay",
                "summary": f"Razorpay payment status is '{payment.get('status')}'. Awaiting admin verification.",
            }
        except Exception as err:
            logger.warning("Razorpay verification error: %s", err)
            return {
                "ok": True,
                "status": "Pending Verification",
                "verificationMethod": "pending",
                "verifiedAmount": None,
                "provider": "razorpay",
                "summary": f"Razorpay verification unavailable ({err}). Queued for manual review.",
            }

    # Cashfree API verification
    if effective_provider == "cashfree" and env["cashfree_client_id"] and env["cashfree_client_secret"]:
        try:
            host = (
                "https://sandbox.cashfree.com"
                if env["cashfree_env"] == "sandbox"
                else "https://api.cashfree.com"
            )
            resp = requests.get(
                f"{host}/pg/orders/{quote(norm_id, safe='')}",
                headers={
                    "x-client-id": env["cashfree_client_id"],
                    "x-client-secret": env["cashfree_client_secret"],
                    "x-api-version": "2023-08-01",
                },
                timeout=12,
            )
            if not resp.ok:
                return {
                    "ok": True,
                    "status": "Pending Verification",
                    "verificationMethod": "pending",
                    "verifiedAmount": None,
                    "provider": "cashfree",
                    "summary": f"Cashfree API returned HTTP {resp.status_code}. Queued for manual admin verification.",
                }
            order = resp.json()
            paid_inr = float(order.get("order_amount", 0))
            if (
                order.get("order_status") == "PAID"
                and order.get("order_currency") == currency
                and paid_inr == expected_amount
            ):
                return {
                    "ok": True,
                    "status": "Verified",
                    "verificationMethod": "provider_api",
                    "verifiedAmount": int(paid_inr),
                    "provider": "cashfree",
                    "summary": f"Verified via Cashfree API: status=PAID, amount=₹{int(paid_inr)}.",
                }
            if order.get("order_status") == "PAID" and paid_inr != expected_amount:
                return {
                    "ok": False,
                    "status": "Rejected",
                    "verificationMethod": "provider_api",
                    "verifiedAmount": paid_inr,
                    "provider": "cashfree",
                    "reason": f"Amount mismatch: expected ₹{expected_amount}, received ₹{paid_inr}.",
                    "summary": f"Cashfree amount mismatch: expected ₹{expected_amount}, received ₹{paid_inr}.",
                }
            return {
                "ok": True,
                "status": "Pending Verification",
                "verificationMethod": "provider_api",
                "verifiedAmount": paid_inr or None,
                "provider": "cashfree",
                "summary": f"Cashfree order status is '{order.get('order_status')}'. Awaiting admin verification.",
            }
        except Exception as err:
            logger.warning("Cashfree verification error: %s", err)
            return {
                "ok": True,
                "status": "Pending Verification",
                "verificationMethod": "pending",
                "verifiedAmount": None,
                "provider": "cashfree",
                "summary": f"Cashfree verification unavailable ({err}). Queued for manual review.",
            }

    return {
        "ok": True,
        "status": "Pending Verification",
        "verificationMethod": "pending",
        "verifiedAmount": None,
        "provider": effective_provider if effective_provider in {"razorpay", "cashfree"} else "manual_upi",
        "summary": (
            "Transaction ID format validated and uniqueness verified. "
            "Automated provider verification is unavailable; awaiting manual admin verification."
        ),
    }
