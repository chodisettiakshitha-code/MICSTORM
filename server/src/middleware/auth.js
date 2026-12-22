import { AdminUser } from '../models/AdminUser.js';
import { connectDB } from '../config/db.js';
import { verifyAdminToken } from '../utils/security.js';

export function extractBearerOrCookieToken(req) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (req.cookies && req.cookies.micstorm_admin_token) {
    return req.cookies.micstorm_admin_token;
  }
  return null;
}

export async function requireAdminAuth(req, res, next) {
  try {
    const token = extractBearerOrCookieToken(req);
    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required. Please sign in to the Admin Dashboard.',
      });
    }

    let payload;
    try {
      payload = verifyAdminToken(token);
    } catch {
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired admin session. Please sign in again.',
      });
    }

    await connectDB();
    const admin = await AdminUser.findById(payload.sub).lean();
    if (!admin || !admin.isActive) {
      return res.status(401).json({
        success: false,
        message: 'Admin account is inactive or no longer exists.',
      });
    }

    req.admin = {
      id: String(admin._id),
      name: admin.name,
      email: admin.email,
      role: admin.role,
    };
    return next();
  } catch (err) {
    return next(err);
  }
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.admin) {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }
    if (!allowedRoles.includes(req.admin.role)) {
      return res.status(403).json({
        success: false,
        message: 'Insufficient permissions for this action.',
      });
    }
    return next();
  };
}
