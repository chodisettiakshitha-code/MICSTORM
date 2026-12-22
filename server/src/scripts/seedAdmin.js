import { connectDB } from '../config/db.js';
import '../config/env.js';
import { AdminUser } from '../models/AdminUser.js';
import { hashPassword } from '../utils/security.js';

async function seedAdmin() {
  const name = process.env.ADMIN_DEFAULT_NAME || 'MIC STORM Super Admin';
  const email = (process.env.ADMIN_DEFAULT_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_DEFAULT_PASSWORD || '';

  if (!email || !password) {
    console.error(
      'ERROR: Set ADMIN_DEFAULT_EMAIL and ADMIN_DEFAULT_PASSWORD in .env before running seed:admin.'
    );
    process.exit(1);
  }
  if (password.length < 10) {
    console.error('ERROR: ADMIN_DEFAULT_PASSWORD must be at least 10 characters long.');
    process.exit(1);
  }

  await connectDB();
  const passwordHash = await hashPassword(password);
  const existing = await AdminUser.findOne({ email });

  if (existing) {
    existing.name = name;
    existing.passwordHash = passwordHash;
    existing.role = 'super_admin';
    existing.isActive = true;
    await existing.save();
    console.log(`Updated existing super_admin account: ${email}`);
  } else {
    await AdminUser.create({
      name,
      email,
      passwordHash,
      role: 'super_admin',
      isActive: true,
    });
    console.log(`Created super_admin account: ${email}`);
  }

  process.exit(0);
}

seedAdmin().catch((err) => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});
