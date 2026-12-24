"""Comprehensive test suite for MIC STORM 2027 Python Flask + SQLite Backend.

Uses an isolated temporary SQLite database so tests never touch user data.
Covers every unit validation rule, security check, Vercel edge case, and full
registration-to-payment + QR verification + admin dashboard workflow.
"""
import io
import json
import os
import tempfile
import unittest
from unittest.mock import patch

from backend.config.database import get_db, reset_db_cache
from backend.config.settings import get_env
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
                "registrationFee": 1,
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
                "registrationFee": 200,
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


class FlaskSqliteEndToEndTests(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.db_path = os.path.join(self.tmpdir.name, "test_micstorm.db")
        self.env_patch = patch.dict(
            os.environ,
            {
                "DATABASE_URL": "",
                "POSTGRES_URL": "",
                "SQLITE_DB_PATH": self.db_path,
                "ADMIN_DEFAULT_NAME": "Test Admin",
                "ADMIN_DEFAULT_EMAIL": "admin@micstorm2027.local",
                "ADMIN_DEFAULT_PASSWORD": "MicStorm@2027Admin!",
                "SMTP_HOST": "",
                "SMTP_USER": "",
                "SMTP_PASS": "",
                "RESEND_API_KEY": "",
                "BLOB_READ_WRITE_TOKEN": "",
                "CLOUDINARY_CLOUD_NAME": "",
                "CLOUDINARY_API_KEY": "",
                "CLOUDINARY_API_SECRET": "",
                "ALLOW_DB_SCREENSHOT_FALLBACK": "true",
            },
        )
        self.env_patch.start()
        reset_db_cache()
        from backend.app import create_app

        self.app = create_app()
        self.client = self.app.test_client()

    def tearDown(self):
        reset_db_cache()
        self.env_patch.stop()
        self.tmpdir.cleanup()

    def _multipart_reg(self, payload: dict, file_bytes: bytes = VALID_PNG, mime: str = "image/png", fname: str = "proof.png"):
        return {
            "payload": json.dumps(payload),
            "screenshot": (io.BytesIO(file_bytes), fname, mime),
        }

    def test_complete_registration_payment_qr_and_admin_workflow(self):
        # 1. Health check reports SQLite connected (zero MongoDB!)
        r_health = self.client.get("/api/health")
        self.assertEqual(r_health.status_code, 200)
        health = r_health.get_json()
        self.assertTrue(health["success"])
        self.assertEqual(health["database"]["engine"], "sqlite")
        self.assertTrue(health["database"]["connected"])
        self.assertNotIn("mongodb", json.dumps(health).lower())

        # 2. Public config returns event details cleanly
        r_cfg = self.client.get("/api/config")
        self.assertEqual(r_cfg.status_code, 200)
        cfg = r_cfg.get_json()
        self.assertEqual(cfg["event"]["name"], "MIC STORM 2027")
        self.assertEqual(cfg["event"]["feePerPerson"], 200)
        self.assertEqual(len(cfg["event"]["domains"]), 4)

        # 3. Protected admin endpoints return 401 when unauthenticated
        for ep in ["/api/admin/stats", "/api/admin/registrations", "/api/admin/settings", "/api/admin/me"]:
            self.assertEqual(self.client.get(ep).status_code, 401, ep)

        # 4. Spoofed image upload rejected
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

        # 5. Single participant registration (₹200)
        r_solo = self.client.post(
            "/api/registrations",
            data=self._multipart_reg(
                {
                    "teamName": "SQLite Solo Team",
                    "collegeName": "MIC College of Technology",
                    "collegeCategory": "MIC College",
                    "department": "CSE",
                    "yearOfStudy": "3rd Year",
                    "domain": "AI / ML",
                    "teamLeader": {
                        "fullName": "Solo Leader",
                        "email": "solo@example.edu",
                        "mobile": "9876543210",
                        "collegeId": "22MIC101",
                    },
                    "hasSecondMember": False,
                    "transactionId": "888777666551",
                }
            ),
            content_type="multipart/form-data",
        )
        self.assertEqual(r_solo.status_code, 201, r_solo.get_data(as_text=True))
        solo = r_solo.get_json()["registration"]
        self.assertEqual(solo["registrationFee"], 200)
        self.assertEqual(solo["participantCount"], 1)
        self.assertEqual(solo["paymentStatus"], "Pending Verification")

        # 6. Two-member registration (₹400) with mobile non-standard image/jpg MIME
        jpeg_bytes = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01"
        r_duo = self.client.post(
            "/api/registrations",
            data=self._multipart_reg(
                {
                    "teamName": "SQLite Duo Team",
                    "collegeName": "External Engineering College",
                    "collegeCategory": "Other College",
                    "department": "IT",
                    "yearOfStudy": "4th Year",
                    "domain": "Cybersecurity",
                    "teamLeader": {
                        "fullName": "Duo Leader",
                        "email": "duo1@example.edu",
                        "mobile": "9876500011",
                    },
                    "hasSecondMember": True,
                    "secondMember": {
                        "fullName": "Duo Member",
                        "email": "duo2@example.edu",
                        "mobile": "9876500022",
                    },
                    "transactionId": "888777666552",
                },
                file_bytes=jpeg_bytes,
                mime="image/jpg",
                fname="receipt.jpg",
            ),
            content_type="multipart/form-data",
        )
        self.assertEqual(r_duo.status_code, 201, r_duo.get_data(as_text=True))
        duo = r_duo.get_json()["registration"]
        self.assertEqual(duo["registrationFee"], 400)
        self.assertEqual(duo["participantCount"], 2)

        # 7. Duplicate transaction ID rejected (409)
        r_dup = self.client.post(
            "/api/registrations",
            data=self._multipart_reg(
                {
                    "teamName": "Dup Txn Team",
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

        # 8. Public QR verification (NO PII) & PNG download
        r_ver = self.client.get(f"/api/verify/{solo['verifyToken']}")
        self.assertEqual(r_ver.status_code, 200)
        ver = r_ver.get_json()["verification"]
        self.assertEqual(ver["registrationId"], solo["registrationId"])
        self.assertNotIn("email", ver)
        self.assertNotIn("mobile", ver)
        self.assertNotIn("transactionId", ver)

        r_qr_png = self.client.get(f"/api/qr/{solo['verifyToken']}.png")
        self.assertEqual(r_qr_png.status_code, 200)
        self.assertTrue(r_qr_png.data.startswith(b"\x89PNG"))

        # 9. Admin login (auto-seeded from env!)
        r_login = self.client.post(
            "/api/admin/login",
            json={"email": "admin@micstorm2027.local", "password": "MicStorm@2027Admin!"},
        )
        self.assertEqual(r_login.status_code, 200, r_login.get_data(as_text=True))
        token = r_login.get_json()["token"]
        headers = {"Authorization": f"Bearer {token}"}

        # 10. Stats, search, detail, and authenticated SQLite BLOB screenshot streaming
        self.assertEqual(self.client.get("/api/admin/me", headers=headers).status_code, 200)
        stats = self.client.get("/api/admin/stats", headers=headers).get_json()["stats"]
        self.assertEqual(stats["totalRegistrations"], 2)
        self.assertEqual(stats["totalParticipants"], 3)
        self.assertEqual(stats["expectedRevenue"], 600)

        items = self.client.get(
            f"/api/admin/registrations?search={solo['registrationId']}", headers=headers
        ).get_json()["items"]
        self.assertEqual(len(items), 1)

        det = self.client.get(
            f"/api/admin/registrations/{items[0]['_id']}", headers=headers
        ).get_json()
        self.assertEqual(det["payment"]["screenshot"]["storageProvider"], "database")
        shot_id = det["payment"]["screenshot"]["screenshotDocId"]
        r_shot = self.client.get(f"/api/admin/screenshots/{shot_id}", headers=headers)
        self.assertEqual(r_shot.status_code, 200)
        self.assertEqual(r_shot.mimetype, "image/png")
        self.assertEqual(r_shot.data, VALID_PNG)

        # 11. Verify payment, resend email, check email logs
        r_pay = self.client.patch(
            f"/api/admin/registrations/{items[0]['_id']}/payment",
            headers=headers,
            json={"status": "Verified", "notifyLeader": True},
        )
        self.assertEqual(r_pay.status_code, 200)
        self.assertEqual(r_pay.get_json()["paymentStatus"], "Verified")

        self.assertEqual(
            self.client.post(f"/api/admin/registrations/{items[0]['_id']}/resend-email", headers=headers).status_code,
            200,
        )
        logs = self.client.get("/api/admin/email-logs", headers=headers).get_json()["logs"]
        self.assertGreaterEqual(len(logs), 3)

        # 12. Attendance check-in + duplicate block (409)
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

        # 13. CSV & Excel exports
        r_csv = self.client.get("/api/admin/export/csv", headers=headers)
        self.assertEqual(r_csv.status_code, 200)
        self.assertIn(solo["registrationId"].encode(), r_csv.data)

        r_xlsx = self.client.get("/api/admin/export/excel", headers=headers)
        self.assertEqual(r_xlsx.status_code, 200)
        self.assertTrue(r_xlsx.data.startswith(b"PK"))

        # 14. Settings GET / PUT persistence
        r_set_put = self.client.put(
            "/api/admin/settings",
            headers=headers,
            json={"upiId": "miccollege@upi", "upiPayeeName": "MIC College Test"},
        )
        self.assertEqual(r_set_put.status_code, 200)
        cfg_after = self.client.get("/api/config").get_json()
        self.assertTrue(cfg_after["payment"]["configured"])
        self.assertEqual(cfg_after["payment"]["upiId"], "miccollege@upi")

        # 15. Logout & 404 unknown API
        self.assertEqual(self.client.post("/api/admin/logout").status_code, 200)
        self.assertEqual(self.client.get("/api/does-not-exist").status_code, 404)

    def test_empty_env_and_failed_cloud_storage_fallback(self):
        with patch.dict(
            os.environ,
            {
                "PORT": "",
                "SMTP_PORT": "",
                "SMTP_SECURE": "",
                "ALLOW_DB_SCREENSHOT_FALLBACK": "",
            },
        ):
            env = get_env()
            self.assertEqual(env["port"], 5000)
            self.assertEqual(env["smtp_port"], 465)
            self.assertTrue(env["smtp_secure"])
            self.assertTrue(env["allow_db_screenshot_fallback"])

        with patch.dict(os.environ, {"BLOB_READ_WRITE_TOKEN": "invalid-test-token"}):
            with patch(
                "backend.services.storage_service._upload_vercel_blob",
                side_effect=RuntimeError("Vercel Blob 403"),
            ):
                with patch(
                    "backend.routes.public_routes.send_registration_emails",
                    side_effect=RuntimeError("SMTP crash"),
                ):
                    r = self.client.post(
                        "/api/registrations",
                        data=self._multipart_reg(
                            {
                                "teamName": "Fallback Team",
                                "collegeName": "MIC College",
                                "collegeCategory": "MIC College",
                                "department": "CSE",
                                "yearOfStudy": "3rd Year",
                                "domain": "AI / ML",
                                "teamLeader": {
                                    "fullName": "Fallback User",
                                    "email": "fallback@example.edu",
                                    "mobile": "9876543210",
                                },
                                "hasSecondMember": False,
                                "transactionId": "777666555441",
                            }
                        ),
                        content_type="multipart/form-data",
                    )
        self.assertEqual(r.status_code, 201, r.get_data(as_text=True))
        self.assertEqual(r.get_json()["registration"]["emailNotifications"]["organizer"], "Failed")

    def test_single_admin_enforcement_and_bcrypt_hash_env(self):
        # Generate a bcrypt hash (zero plaintext password in env!)
        test_pw = "TestOnlyBcrypt#9876"
        pw_hash = hash_password(test_pw)
        self.assertTrue(pw_hash.startswith("$2"))

        with patch.dict(
            os.environ,
            {
                "ADMIN_DEFAULT_EMAIL": "chodisettiakshitha@gmail.com",
                "ADMIN_DEFAULT_PASSWORD": "",
                "ADMIN_PASSWORD_HASH": pw_hash,
            },
        ):
            reset_db_cache()
            from backend.app import create_app

            single_app = create_app()
            client = single_app.test_client()

            # Verify old admin@micstorm2027.local is deactivated and rejected
            r_old = client.post(
                "/api/admin/login",
                json={"email": "admin@micstorm2027.local", "password": "MicStorm@2027Admin!"},
            )
            self.assertEqual(r_old.status_code, 401)

            # Manually insert an unauthorized active admin row directly in DB — MUST still be blocked!
            db = get_db()
            db.execute(
                """
                INSERT INTO admin_users (id, name, email, password_hash, role, is_active, created_at, updated_at)
                VALUES ('intruder-1', 'Intruder', 'intruder@example.com', ?, 'super_admin', 1, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')
                """,
                (pw_hash,),
            )
            r_intruder = client.post(
                "/api/admin/login",
                json={"email": "intruder@example.com", "password": test_pw},
            )
            self.assertEqual(r_intruder.status_code, 401)

            # Verify stored password in DB is bcrypt hash, NEVER plain text
            row = db.fetch_one(
                "SELECT password_hash, is_active FROM admin_users WHERE email = ?",
                ("chodisettiakshitha@gmail.com",),
            )
            self.assertIsNotNone(row)
            self.assertEqual(row["is_active"], 1)
            self.assertTrue(row["password_hash"].startswith("$2"))
            self.assertNotEqual(row["password_hash"], test_pw)

            # Authorized single admin email + matching password succeeds
            r_ok = client.post(
                "/api/admin/login",
                json={"email": "chodisettiakshitha@gmail.com", "password": test_pw},
            )
            self.assertEqual(r_ok.status_code, 200)
            token = r_ok.get_json()["token"]
            self.assertEqual(
                client.get("/api/admin/me", headers={"Authorization": f"Bearer {token}"}).status_code,
                200,
            )

            # Wrong password rejected
            r_bad_pw = client.post(
                "/api/admin/login",
                json={"email": "chodisettiakshitha@gmail.com", "password": "WrongPassword123!"},
            )
            self.assertEqual(r_bad_pw.status_code, 401)

    def test_vercel_admin_email_password_and_missing_jwt_secret(self):
        # 1. ADMIN_EMAIL + ADMIN_PASSWORD (Vercel naming) works seamlessly on a fresh container!
        with patch.dict(
            os.environ,
            {
                "ADMIN_DEFAULT_EMAIL": "",
                "ADMIN_DEFAULT_PASSWORD": "",
                "ADMIN_PASSWORD_HASH": "",
                "ADMIN_EMAIL": "chodisettiakshitha@gmail.com",
                "ADMIN_PASSWORD": "VercelProdPassword@2027",
                "JWT_SECRET": "a" * 48,
                "VERCEL": "1",
            },
        ):
            env = get_env()
            self.assertEqual(env["admin_default_email"], "chodisettiakshitha@gmail.com")
            self.assertEqual(env["admin_default_password"], "VercelProdPassword@2027")

            r_ok = self.client.post(
                "/api/admin/login",
                json={"email": "chodisettiakshitha@gmail.com", "password": "VercelProdPassword@2027"},
            )
            self.assertEqual(r_ok.status_code, 200, r_ok.get_data(as_text=True))
            body = r_ok.get_json()
            self.assertTrue(body["success"])
            self.assertIn("token", body)
            # Never expose password or hash in API response
            self.assertNotIn("password", json.dumps(body).lower())
            self.assertNotIn("password_hash", json.dumps(body).lower())

            # Health endpoint reports auth flags cleanly without leaking secrets
            health = self.client.get("/api/health").get_json()
            self.assertTrue(health["auth"]["adminConfigured"])
            self.assertTrue(health["auth"]["jwtConfigured"])
            self.assertNotIn("a" * 48, json.dumps(health))

            # Wrong email blocked
            r_wrong = self.client.post(
                "/api/admin/login",
                json={"email": "someoneelse@gmail.com", "password": "VercelProdPassword@2027"},
            )
            self.assertEqual(r_wrong.status_code, 401)

        # 2. Missing JWT_SECRET in production returns clear 503 (never opaque 500!)
        import backend.config.settings as settings_mod
        orig_prod = settings_mod.IS_PRODUCTION
        try:
            settings_mod.IS_PRODUCTION = True
            with patch.dict(
                os.environ,
                {
                    "ADMIN_EMAIL": "chodisettiakshitha@gmail.com",
                    "ADMIN_PASSWORD": "VercelProdPassword@2027",
                    "JWT_SECRET": "",
                    "VERCEL": "1",
                },
            ):
                r_no_jwt = self.client.post(
                    "/api/admin/login",
                    json={"email": "chodisettiakshitha@gmail.com", "password": "VercelProdPassword@2027"},
                )
                self.assertEqual(r_no_jwt.status_code, 503)
                self.assertEqual(r_no_jwt.get_json()["code"], "JWT_SECRET_MISSING")
        finally:
            settings_mod.IS_PRODUCTION = orig_prod


if __name__ == "__main__":
    unittest.main()
