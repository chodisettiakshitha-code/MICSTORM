"""Comprehensive test suite for MIC STORM 2027 Python Flask Backend.

Covers unit security/validation tests AND full live Flask + MongoDB E2E API tests:
  - /api/health, /api/config
  - Single participant (₹200) & tampered fee lock
  - Two-member registration (₹400) & duplicate email rejection
  - Duplicate Transaction ID rejection (409)
  - Junk/invalid Transaction ID rejection (400)
  - Image magic byte rejection (spoofed PNG)
  - Unique non-PII QR generation + /api/verify/<token> + /api/qr/<token>.png
  - Admin login (bcrypt compatibility with existing seeded hash!), /api/admin/me, /api/admin/stats
  - Registration list search/filter + detail + authenticated screenshot streaming
  - Payment verify/reject update
  - Email resend + email audit logs
  - Attendance check-in + duplicate check-in block (409)
  - CSV & Excel (.xlsx) exports + CSV formula neutralization
  - Settings GET / PUT + logout
"""
import io
import json
import unittest

from backend.app import app
from backend.config.database import get_db
from backend.services.payment_service import verify_payment_with_provider
from backend.services.qr_service import create_registration_qr
from backend.utils.security import (
    escape_csv_cell,
    hash_password,
    hash_qr_token,
    verify_password,
)
from backend.utils.validation import (
    validate_image_magic_bytes,
    validate_registration_payload,
    validate_transaction_id_format,
)

# Minimal valid 1x1 PNG
VALID_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x06\x00\x00\x00\x1f\x15c4\x00\x00\x00\rIDATx\x9cc\xf8\xcf\xc0\xf0"
    b"\x1f\x00\x05\x00\x01\xff\x89\x99=\x1d\x00\x00\x00\x00IEND\xaeB`\x82"
)


class UnitValidationAndSecurityTests(unittest.TestCase):
    def test_single_participant_fee_lock(self):
        ok, data = validate_registration_payload(
            {
                "teamName": "Solo Storm",
                "collegeName": "MIC College of Technology",
                "collegeCategory": "MIC College",
                "department": "CSE",
                "yearOfStudy": "3rd Year",
                "domain": "AI / ML",
                "teamLeader": {
                    "fullName": "Aarav Reddy",
                    "email": "aarav@example.edu",
                    "mobile": "9876543210",
                },
                "hasSecondMember": False,
                "secondMember": {"fullName": "Ghost"},
                "registrationFee": 1,  # tampered fee must be ignored
                "transactionId": "435612345678",
            }
        )
        self.assertTrue(ok)
        self.assertEqual(data["participantCount"], 1)
        self.assertEqual(data["registrationFee"], 200)
        self.assertIsNone(data["secondMember"])

    def test_two_member_fee_and_duplicate_email(self):
        ok, data = validate_registration_payload(
            {
                "teamName": "Twin Force",
                "collegeName": "VIT AP",
                "collegeCategory": "Other College",
                "department": "IT",
                "yearOfStudy": "4th Year",
                "domain": "Cybersecurity",
                "teamLeader": {
                    "fullName": "Leader One",
                    "email": "leader@example.edu",
                    "mobile": "9876543210",
                },
                "hasSecondMember": True,
                "secondMember": {
                    "fullName": "Member Two",
                    "email": "member2@example.edu",
                    "mobile": "9123456789",
                },
                "registrationFee": 200,  # tampered fee must become 400
                "transactionId": "T2601151234567890",
            }
        )
        self.assertTrue(ok)
        self.assertEqual(data["participantCount"], 2)
        self.assertEqual(data["registrationFee"], 400)

        ok_dup, errs = validate_registration_payload(
            {
                "teamName": "Dup Email",
                "collegeName": "MIC College",
                "collegeCategory": "MIC College",
                "department": "CSE",
                "yearOfStudy": "2nd Year",
                "domain": "Blockchain",
                "teamLeader": {
                    "fullName": "Leader One",
                    "email": "same@example.edu",
                    "mobile": "9876543210",
                },
                "hasSecondMember": True,
                "secondMember": {
                    "fullName": "Member Two",
                    "email": "same@example.edu",
                    "mobile": "9123456789",
                },
                "transactionId": "435612345678",
            }
        )
        self.assertFalse(ok_dup)
        self.assertTrue(any(e["field"] == "secondMember.email" for e in errs))

    def test_transaction_id_validation_and_honest_status(self):
        self.assertFalse(validate_transaction_id_format("", "manual_upi")["valid"])
        self.assertFalse(validate_transaction_id_format("TEST", "manual_upi")["valid"])
        self.assertFalse(validate_transaction_id_format("FAKE12345678", "manual_upi")["valid"])
        self.assertFalse(validate_transaction_id_format("111111111111", "manual_upi")["valid"])
        self.assertTrue(validate_transaction_id_format("435612345678", "manual_upi")["valid"])
        self.assertTrue(validate_transaction_id_format("pay_P9xAbCdEf12345", "razorpay")["valid"])
        self.assertFalse(validate_transaction_id_format("bad_rzp", "razorpay")["valid"])

        res = verify_payment_with_provider("435612345678", 200, "INR", "manual_upi")
        self.assertTrue(res["ok"])
        self.assertEqual(res["status"], "Pending Verification")

        junk = verify_payment_with_provider("FAKE99999999", 200, "INR", "manual_upi")
        self.assertFalse(junk["ok"])
        self.assertEqual(junk["status"], "Rejected")

    def test_qr_has_no_pii_and_is_unique(self):
        qr1 = create_registration_qr("MS27-1001-ABCD", "https://micstorm.vercel.app")
        qr2 = create_registration_qr("MS27-1001-ABCD", "https://micstorm.vercel.app")
        self.assertNotEqual(qr1["token"], qr2["token"])
        self.assertTrue(qr1["qrCodeDataUrl"].startswith("data:image/png;base64,"))
        self.assertEqual(qr1["tokenHash"], hash_qr_token(qr1["token"]))
        self.assertNotIn("@", qr1["verifyUrl"])
        self.assertNotIn("9876543210", qr1["verifyUrl"])

    def test_magic_bytes_password_and_csv_escape(self):
        self.assertTrue(validate_image_magic_bytes(VALID_PNG, "image/png"))
        self.assertFalse(validate_image_magic_bytes(b"<?php echo 'evil'; ?>", "image/png"))

        pw_hash = hash_password("StrongPass@2027!")
        self.assertTrue(verify_password("StrongPass@2027!", pw_hash))
        self.assertFalse(verify_password("Wrong!", pw_hash))

        self.assertEqual(escape_csv_cell('=CMD("calc")'), "\"'=CMD(\"\"calc\"\")\"")
        self.assertEqual(escape_csv_cell("+1+2"), "'+1+2")


class FlaskApiAndMongoIntegrationTests(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()
        self.created_reg_ids = []
        self.original_settings = None

    def tearDown(self):
        if self.created_reg_ids:
            db = get_db()
            db["registrations"].delete_many({"registrationId": {"$in": self.created_reg_ids}})
            db["payment_records"].delete_many({"registrationId": {"$in": self.created_reg_ids}})
            db["payment_screenshots"].delete_many({"registrationId": {"$in": self.created_reg_ids}})
            db["email_notifications"].delete_many({"registrationId": {"$in": self.created_reg_ids}})
            db["attendance"].delete_many({"registrationId": {"$in": self.created_reg_ids}})
        if self.original_settings is not None:
            db = get_db()
            if self.original_settings == "MISSING":
                db["settings"].delete_one({"key": "global"})
            else:
                db["settings"].replace_one({"key": "global"}, self.original_settings, upsert=True)

    def _multipart_reg(self, payload: dict, file_bytes: bytes = VALID_PNG, mime: str = "image/png"):
        return {
            "payload": json.dumps(payload),
            "screenshot": (io.BytesIO(file_bytes), "proof.png", mime),
        }

    def test_full_end_to_end_api_and_mongodb_workflow(self):
        # 1. Health & Config
        r_health = self.client.get("/api/health")
        self.assertEqual(r_health.status_code, 200)
        health = r_health.get_json()
        self.assertTrue(health["success"])
        self.assertTrue(health["database"]["connected"], f"DB not connected: {health}")
        self.assertIn("Flask", health["service"])

        r_cfg = self.client.get("/api/config")
        self.assertEqual(r_cfg.status_code, 200)
        cfg = r_cfg.get_json()
        self.assertEqual(cfg["event"]["name"], "MIC STORM 2027")
        self.assertEqual(cfg["event"]["feePerPerson"], 200)
        self.assertEqual(len(cfg["event"]["domains"]), 4)

        # 2. Protected routes must return 401 unauthenticated
        for ep in ["/api/admin/stats", "/api/admin/registrations", "/api/admin/settings", "/api/admin/me"]:
            self.assertEqual(self.client.get(ep).status_code, 401, ep)

        # 3. Spoofed image upload rejected
        r_spoof = self.client.post(
            "/api/registrations",
            data=self._multipart_reg(
                {
                    "teamName": "Spoof Test",
                    "collegeName": "MIC College",
                    "collegeCategory": "MIC College",
                    "department": "CSE",
                    "yearOfStudy": "3rd Year",
                    "domain": "AI / ML",
                    "teamLeader": {"fullName": "Spoof", "email": "spoof@example.edu", "mobile": "9876543210"},
                    "hasSecondMember": False,
                    "transactionId": "999888777661",
                },
                file_bytes=b"not a real png file content!",
            ),
            content_type="multipart/form-data",
        )
        self.assertEqual(r_spoof.status_code, 400)
        self.assertEqual(r_spoof.get_json()["code"], "INVALID_SCREENSHOT")

        # 4. Solo registration (₹200)
        r_solo = self.client.post(
            "/api/registrations",
            data=self._multipart_reg(
                {
                    "teamName": "Flask Solo Team",
                    "collegeName": "MIC College of Technology",
                    "collegeCategory": "MIC College",
                    "department": "CSE",
                    "yearOfStudy": "3rd Year",
                    "domain": "AI / ML",
                    "teamLeader": {
                        "fullName": "Flask Leader",
                        "email": "flask.solo@example.edu",
                        "mobile": "9876543210",
                        "collegeId": "22MIC777",
                    },
                    "hasSecondMember": False,
                    "transactionId": "888777666551",
                }
            ),
            content_type="multipart/form-data",
        )
        self.assertEqual(r_solo.status_code, 201, r_solo.get_data(as_text=True))
        solo = r_solo.get_json()["registration"]
        self.created_reg_ids.append(solo["registrationId"])
        self.assertEqual(solo["registrationFee"], 200)
        self.assertEqual(solo["participantCount"], 1)
        self.assertEqual(solo["paymentStatus"], "Pending Verification")

        # 5. Duo registration (₹400)
        r_duo = self.client.post(
            "/api/registrations",
            data=self._multipart_reg(
                {
                    "teamName": "Flask Duo Team",
                    "collegeName": "Other Engineering College",
                    "collegeCategory": "Other College",
                    "department": "IT",
                    "yearOfStudy": "4th Year",
                    "domain": "Cybersecurity",
                    "teamLeader": {
                        "fullName": "Duo Leader",
                        "email": "flask.duo1@example.edu",
                        "mobile": "9876500011",
                    },
                    "hasSecondMember": True,
                    "secondMember": {
                        "fullName": "Duo Member",
                        "email": "flask.duo2@example.edu",
                        "mobile": "9876500022",
                    },
                    "transactionId": "888777666552",
                }
            ),
            content_type="multipart/form-data",
        )
        self.assertEqual(r_duo.status_code, 201, r_duo.get_data(as_text=True))
        duo = r_duo.get_json()["registration"]
        self.created_reg_ids.append(duo["registrationId"])
        self.assertEqual(duo["registrationFee"], 400)
        self.assertEqual(duo["participantCount"], 2)

        # 6. Duplicate transaction ID rejected (409)
        r_dup = self.client.post(
            "/api/registrations",
            data=self._multipart_reg(
                {
                    "teamName": "Dup Txn",
                    "collegeName": "MIC College",
                    "collegeCategory": "MIC College",
                    "department": "CSE",
                    "yearOfStudy": "2nd Year",
                    "domain": "Blockchain",
                    "teamLeader": {"fullName": "Dup", "email": "dup@example.edu", "mobile": "9988776655"},
                    "hasSecondMember": False,
                    "transactionId": "888777666551",
                }
            ),
            content_type="multipart/form-data",
        )
        self.assertEqual(r_dup.status_code, 409)
        self.assertEqual(r_dup.get_json()["code"], "DUPLICATE_TRANSACTION_ID")

        # 7. Public QR verification (NO PII) + downloadable PNG
        r_verify = self.client.get(f"/api/verify/{solo['verifyToken']}")
        self.assertEqual(r_verify.status_code, 200)
        ver = r_verify.get_json()["verification"]
        self.assertEqual(ver["registrationId"], solo["registrationId"])
        self.assertNotIn("email", ver)
        self.assertNotIn("mobile", ver)
        self.assertNotIn("transactionId", ver)

        r_qr_png = self.client.get(f"/api/qr/{solo['verifyToken']}.png")
        self.assertEqual(r_qr_png.status_code, 200)
        self.assertEqual(r_qr_png.mimetype, "image/png")
        self.assertTrue(r_qr_png.data.startswith(b"\x89PNG"))

        # 8. Admin login (verifies bcrypt hash seeded originally by Node bcryptjs!)
        r_login = self.client.post(
            "/api/admin/login",
            json={"email": "admin@micstorm2027.local", "password": "MicStorm@2027Admin!"},
        )
        self.assertEqual(r_login.status_code, 200, r_login.get_data(as_text=True))
        token = r_login.get_json()["token"]
        headers = {"Authorization": f"Bearer {token}"}

        # 9. Admin me, stats, list, search, detail, screenshot
        self.assertEqual(self.client.get("/api/admin/me", headers=headers).status_code, 200)
        r_stats = self.client.get("/api/admin/stats", headers=headers)
        self.assertEqual(r_stats.status_code, 200)
        self.assertGreaterEqual(r_stats.get_json()["stats"]["totalRegistrations"], 2)

        r_list = self.client.get(
            f"/api/admin/registrations?search={solo['registrationId']}", headers=headers
        )
        self.assertEqual(r_list.status_code, 200)
        self.assertEqual(len(r_list.get_json()["items"]), 1)

        r_det = self.client.get(f"/api/admin/registrations/{solo['registrationId']}", headers=headers)
        self.assertEqual(r_det.status_code, 200)
        det = r_det.get_json()
        shot_doc_id = det["payment"]["screenshot"]["screenshotDocId"]
        r_shot = self.client.get(f"/api/admin/screenshots/{shot_doc_id}", headers=headers)
        self.assertEqual(r_shot.status_code, 200)
        self.assertEqual(r_shot.mimetype, "image/png")

        # 10. Verify payment status update + resend email + email logs
        r_pay = self.client.patch(
            f"/api/admin/registrations/{solo['registrationId']}/payment",
            headers=headers,
            json={"status": "Verified", "notifyLeader": True},
        )
        self.assertEqual(r_pay.status_code, 200)
        self.assertEqual(r_pay.get_json()["paymentStatus"], "Verified")
        self.assertEqual(r_pay.get_json()["registrationStatus"], "Confirmed")

        r_resend = self.client.post(
            f"/api/admin/registrations/{solo['registrationId']}/resend-email", headers=headers
        )
        self.assertEqual(r_resend.status_code, 200)

        r_logs = self.client.get("/api/admin/email-logs", headers=headers)
        self.assertEqual(r_logs.status_code, 200)
        self.assertGreaterEqual(len(r_logs.get_json()["logs"]), 1)

        # 11. Attendance check-in + duplicate check-in block (409)
        r_ci1 = self.client.post(
            "/api/admin/attendance/check-in",
            headers=headers,
            json={"identifier": solo["verifyUrl"], "method": "qr_scan"},
        )
        self.assertEqual(r_ci1.status_code, 201)
        r_ci2 = self.client.post(
            "/api/admin/attendance/check-in",
            headers=headers,
            json={"identifier": solo["registrationId"], "method": "manual_admin"},
        )
        self.assertEqual(r_ci2.status_code, 409)
        self.assertEqual(r_ci2.get_json()["code"], "ALREADY_CHECKED_IN")

        # 12. CSV & Excel exports
        r_csv = self.client.get("/api/admin/export/csv", headers=headers)
        self.assertEqual(r_csv.status_code, 200)
        self.assertIn(solo["registrationId"].encode(), r_csv.data)

        r_xlsx = self.client.get("/api/admin/export/excel", headers=headers)
        self.assertEqual(r_xlsx.status_code, 200)
        self.assertTrue(r_xlsx.data.startswith(b"PK"))  # Valid .xlsx ZIP header

        # 13. Settings GET / PUT (backup & restore!)
        db = get_db()
        existing_settings = db["settings"].find_one({"key": "global"})
        self.original_settings = existing_settings if existing_settings else "MISSING"

        r_set_get = self.client.get("/api/admin/settings", headers=headers)
        self.assertEqual(r_set_get.status_code, 200)
        r_set_put = self.client.put(
            "/api/admin/settings",
            headers=headers,
            json={"upiPayeeName": "MIC College Test Payee"},
        )
        self.assertEqual(r_set_put.status_code, 200)
        self.assertEqual(r_set_put.get_json()["settings"]["upiPayeeName"], "MIC College Test Payee")

        # 14. Logout + 404 unknown route
        self.assertEqual(self.client.post("/api/admin/logout").status_code, 200)
        self.assertEqual(self.client.get("/api/does-not-exist").status_code, 404)

    def test_vercel_edge_cases_empty_env_and_blob_fallback(self):
        import os
        from unittest.mock import patch
        from backend.config.settings import get_env

        # 1. Empty string env vars (common in Vercel Dashboard) must NOT crash int() or invert bools
        with patch.dict(
            os.environ,
            {
                "PORT": "",
                "SMTP_PORT": "",
                "SMTP_SECURE": "",
                "ALLOW_MONGODB_SCREENSHOT_FALLBACK": "",
            },
        ):
            env = get_env()
            self.assertEqual(env["port"], 5000)
            self.assertEqual(env["smtp_port"], 465)
            self.assertTrue(env["smtp_secure"])
            self.assertTrue(env["allow_mongo_screenshot_fallback"])

        # 2. Failed Vercel Blob upload + post-save email exception must STILL save & return 201
        with patch.dict(os.environ, {"BLOB_READ_WRITE_TOKEN": "invalid-test-token"}):
            with patch(
                "backend.services.storage_service._upload_vercel_blob",
                side_effect=RuntimeError("Simulated Vercel Blob 403"),
            ):
                with patch(
                    "backend.routes.public_routes.send_registration_emails",
                    side_effect=RuntimeError("Simulated SMTP crash"),
                ):
                    r = self.client.post(
                        "/api/registrations",
                        data=self._multipart_reg(
                            {
                                "teamName": "Resilience Team",
                                "collegeName": "MIC College of Technology",
                                "collegeCategory": "MIC College",
                                "department": "CSE",
                                "yearOfStudy": "3rd Year",
                                "domain": "AI / ML",
                                "teamLeader": {
                                    "fullName": "Resilient User",
                                    "email": "resilient@example.edu",
                                    "mobile": "9876543210",
                                },
                                "hasSecondMember": False,
                                "transactionId": "777666555441",
                            }
                        ),
                        content_type="multipart/form-data",
                    )
        self.assertEqual(r.status_code, 201, r.get_data(as_text=True))
        reg = r.get_json()["registration"]
        self.created_reg_ids.append(reg["registrationId"])
        self.assertEqual(reg["registrationFee"], 200)
        self.assertEqual(reg["paymentStatus"], "Pending Verification")
        self.assertEqual(reg["emailNotifications"]["organizer"], "Failed")

        # 3. Verify non-standard image/jpg MIME is accepted when bytes are valid JPEG
        jpeg_bytes = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01"
        r_jpg = self.client.post(
            "/api/registrations",
            data={
                "payload": json.dumps(
                    {
                        "teamName": "Mobile JPG Team",
                        "collegeName": "MIC College",
                        "collegeCategory": "MIC College",
                        "department": "IT",
                        "yearOfStudy": "2nd Year",
                        "domain": "Cybersecurity",
                        "teamLeader": {
                            "fullName": "Mobile User",
                            "email": "mobile@example.edu",
                            "mobile": "9876543211",
                        },
                        "hasSecondMember": False,
                        "transactionId": "777666555442",
                    }
                ),
                "screenshot": (io.BytesIO(jpeg_bytes), "receipt.jpg", "image/jpg"),
            },
            content_type="multipart/form-data",
        )
        self.assertEqual(r_jpg.status_code, 201, r_jpg.get_data(as_text=True))
        self.created_reg_ids.append(r_jpg.get_json()["registration"]["registrationId"])


if __name__ == "__main__":
    unittest.main()
