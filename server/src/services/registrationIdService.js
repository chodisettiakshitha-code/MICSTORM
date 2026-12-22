import crypto from 'node:crypto';
import { Counter } from '../models/Settings.js';

/**
 * Generates an atomic, human-readable, collision-resistant Registration ID.
 * Format: MS27-1001-A9F (sequential counter + short random suffix).
 */
export async function generateRegistrationId() {
  const counter = await Counter.findOneAndUpdate(
    { name: 'registration_ms27' },
    { $inc: { seq: 1 } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
  const seqPart = String(counter.seq).padStart(4, '0');
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `MS27-${seqPart}-${suffix}`;
}
