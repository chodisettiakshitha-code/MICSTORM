import QRCode from 'qrcode';
import { getEnv } from '../config/env.js';
import { generateQrToken, hashQrToken } from '../utils/security.js';

/**
 * Generates a unique QR code containing ONLY:
 *   - registrationId
 *   - secure verification URL
 *   - unique opaque verification token
 * NEVER includes personal details (email, phone, college ID, transaction ID).
 */
export async function createRegistrationQr(registrationId, baseUrlOverride) {
  const env = getEnv();
  const baseUrl = (baseUrlOverride || env.appBaseUrl).replace(/\/+$/, '');
  const token = generateQrToken(registrationId);
  const tokenHash = hashQrToken(token);
  const verifyUrl = `${baseUrl}/verify/${token}`;

  // JSON payload is encoded inside the QR if parsed programmatically,
  // or direct URL so mobile camera scanners immediately open the verification page!
  // Direct URL ensures seamless phone-camera scanning straight to /verify/:token.
  const qrCodeDataUrl = await QRCode.toDataURL(verifyUrl, {
    errorCorrectionLevel: 'H',
    type: 'image/png',
    width: 480,
    margin: 2,
    color: {
      dark: '#040b1f',
      light: '#ffffff',
    },
  });

  return {
    registrationId,
    token,
    tokenHash,
    verifyUrl,
    qrCodeDataUrl,
  };
}

export async function renderQrPngBuffer(verifyUrl) {
  return QRCode.toBuffer(verifyUrl, {
    errorCorrectionLevel: 'H',
    type: 'png',
    width: 600,
    margin: 2,
    color: {
      dark: '#040b1f',
      light: '#ffffff',
    },
  });
}
