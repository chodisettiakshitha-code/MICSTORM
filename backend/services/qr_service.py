import base64
import io

import qrcode
from qrcode.constants import ERROR_CORRECT_H

from backend.config.settings import get_env
from backend.utils.security import generate_qr_token, hash_qr_token


def render_qr_png_bytes(verify_url: str, box_size: int = 10) -> bytes:
    qr = qrcode.QRCode(
        version=None,
        error_correction=ERROR_CORRECT_H,
        box_size=box_size,
        border=2,
    )
    qr.add_data(verify_url)
    qr.make(fit=True)
    img = qr.make_image(fill_color="#040b1f", back_color="#ffffff")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def create_registration_qr(registration_id: str, base_url_override: str = "") -> dict:
    """
    Generate a unique QR code containing ONLY:
      - opaque verification URL with HMAC token (NO email, phone, collegeId, or transactionId)
    """
    env = get_env()
    base_url = (base_url_override or env["app_base_url"]).rstrip("/")
    token = generate_qr_token(registration_id)
    token_hash = hash_qr_token(token)
    verify_url = f"{base_url}/verify/{token}"

    png_bytes = render_qr_png_bytes(verify_url)
    b64 = base64.b64encode(png_bytes).decode("ascii")
    return {
        "registrationId": registration_id,
        "token": token,
        "tokenHash": token_hash,
        "verifyUrl": verify_url,
        "qrCodeDataUrl": f"data:image/png;base64,{b64}",
    }
