import express from 'express';
import { connectDB } from '../config/db.js';
import { getEnv } from '../config/env.js';
import { requireAdminAuth } from '../middleware/auth.js';
import { adminLoginLimiter } from '../middleware/rateLimit.js';
import { AdminUser } from '../models/AdminUser.js';
import { hashPassword, signAdminToken, verifyPassword } from '../utils/security.js';
import { adminLoginSchema } from '../utils/validation.js';

const router = express.Router();

function setAuthCookie(res, token) {
  const { isProduction } = getEnv();
  res.cookie('micstorm_admin_token', token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'strict' : 'lax',
    maxAge: 12 * 60 * 60 * 1000,
    path: '/',
  });
}

router.post('/login', adminLoginLimiter, async (req, res, next) => {
  try {
    const parsed = adminLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: parsed.error.issues[0]?.message || 'Email and password are required.',
      });
    }

    await connectDB();
    const { email, password } = parsed.data;
    const admin = await AdminUser.findOne({ email }).select('+passwordHash');

    if (!admin || !admin.isActive) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    const valid = await verifyPassword(password, admin.passwordHash);
    if (!valid) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    admin.lastLoginAt = new Date();
    await admin.save();

    const token = signAdminToken(admin);
    setAuthCookie(res, token);

    return res.json({
      success: true,
      token,
      admin: {
        id: String(admin._id),
        name: admin.name,
        email: admin.email,
        role: admin.role,
        lastLoginAt: admin.lastLoginAt,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/logout', (_req, res) => {
  const { isProduction } = getEnv();
  res.clearCookie('micstorm_admin_token', {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'strict' : 'lax',
    path: '/',
  });
  return res.json({ success: true, message: 'Signed out successfully.' });
});

router.get('/me', requireAdminAuth, (req, res) => {
  return res.json({
    success: true,
    admin: req.admin,
  });
});

// One-time bootstrap check (only works when zero admins exist AND ADMIN_SETUP_KEY matches!)
router.post('/bootstrap', adminLoginLimiter, async (req, res, next) => {
  try {
    const setupKey = process.env.ADMIN_SETUP_KEY || '';
    if (!setupKey || req.body?.setupKey !== setupKey) {
      return res.status(403).json({
        success: false,
        message: 'Bootstrap disabled or invalid setup key.',
      });
    }
    await connectDB();
    const existingCount = await AdminUser.countDocuments();
    if (existingCount > 0) {
      return res.status(409).json({
        success: false,
        message: 'An admin account already exists. Use the login endpoint.',
      });
    }
    const { name, email, password } = req.body || {};
    if (!name || !email || !password || String(password).length < 10) {
      return res.status(400).json({
        success: false,
        message: 'Name, valid email, and password (min 10 chars) are required.',
      });
    }
    const passwordHash = await hashPassword(password);
    const admin = await AdminUser.create({
      name: String(name).trim(),
      email: String(email).trim().toLowerCase(),
      passwordHash,
      role: 'super_admin',
    });
    return res.status(201).json({
      success: true,
      message: 'Super admin account created.',
      admin: { id: String(admin._id), name: admin.name, email: admin.email, role: admin.role },
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
