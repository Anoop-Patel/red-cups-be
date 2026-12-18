import bcrypt from 'bcryptjs';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { env } from '../config/env.js';
import { Admin } from '../models/Admin.js';
import { ApiError } from '../utils/errors.js';
import { normaliseLoginMobile } from '../validation/schemas.js';
import { DEFAULT_WORKSPACE } from '../utils/workspace.js';

// Compared when the account doesn't exist so response time doesn't reveal valid logins
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);
const BCRYPT_ROUNDS = 10;

const signToken = (admin: { _id: unknown; email: string }) =>
  jwt.sign({ sub: String(admin._id), email: admin.email, role: 'admin' }, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'],
  });

const findByIdentifier = (identifier: string) =>
  identifier.includes('@')
    ? Admin.findOne({ email: identifier.toLowerCase() })
    : Admin.findOne({ mobile: normaliseLoginMobile(identifier) });

export const authService = {
  async login(identifier: string, password: string) {
    const admin = await findByIdentifier(identifier).select('+passwordHash');
    const ok = await bcrypt.compare(password, admin?.passwordHash ?? DUMMY_HASH);
    if (!admin || !ok) throw ApiError.unauthorized('Incorrect email/mobile or password');
    return { token: signToken(admin), admin };
  },

  async me(id: string) {
    const admin = await Admin.findById(id);
    if (!admin) throw ApiError.unauthorized();
    return admin;
  },

  /** Verify the current password, store the new one and sign out every other session. */
  async changePassword(id: string, currentPassword: string, newPassword: string) {
    const admin = await Admin.findById(id).select('+passwordHash');
    if (!admin) throw ApiError.unauthorized();
    if (!(await bcrypt.compare(currentPassword, admin.passwordHash))) {
      throw ApiError.badRequest('Current password is incorrect', { currentPassword: 'Current password is incorrect' });
    }
    // whole second, so a token issued right after this (same second) is still valid
    const changedAt = new Date(Math.floor(Date.now() / 1000) * 1000);
    admin.passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    admin.passwordChangedAt = changedAt;
    await admin.save();
    return { token: signToken(admin), admin };
  },

  /** Workspace + the time (epoch seconds) before which tokens are rejected. Null if the admin is gone. */
  async sessionContext(id: string) {
    const admin = await Admin.findById(id).select('passwordChangedAt workspace').lean();
    if (!admin) return null;
    return {
      workspace: admin.workspace || DEFAULT_WORKSPACE,
      validAfter: admin.passwordChangedAt ? Math.floor(new Date(admin.passwordChangedAt).getTime() / 1000) : 0,
    };
  },

  /** Create the first admin from env if none exists. */
  async ensureAdmin() {
    if (await Admin.exists({})) return false;
    await Admin.create({
      name: env.ADMIN_NAME,
      email: env.ADMIN_EMAIL.toLowerCase(),
      mobile: env.ADMIN_MOBILE ?? null,
      passwordHash: await bcrypt.hash(env.ADMIN_PASSWORD, BCRYPT_ROUNDS),
    });
    return true;
  },

  /** Create or update an admin (matched by email or mobile). Signs out its existing sessions. */
  async upsertAdmin(input: { email: string; mobile?: string | null; name: string; password: string; workspace?: string }) {
    const email = input.email.toLowerCase();
    const or: Record<string, string>[] = [{ email }];
    if (input.mobile) or.push({ mobile: input.mobile });
    const matches = await Admin.find({ $or: or });
    if (matches.length > 1) throw new Error('That email and mobile belong to two different admins');
    const fields = {
      name: input.name,
      email,
      mobile: input.mobile ?? null,
      workspace: input.workspace ?? DEFAULT_WORKSPACE,
      passwordHash: await bcrypt.hash(input.password, BCRYPT_ROUNDS),
    };
    if (matches[0]) {
      matches[0].set({ ...fields, passwordChangedAt: new Date(Math.floor(Date.now() / 1000) * 1000) });
      await matches[0].save();
      return 'updated' as const;
    }
    await Admin.create(fields);
    return 'created' as const;
  },
};
