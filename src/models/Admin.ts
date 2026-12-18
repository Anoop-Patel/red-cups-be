import { Schema, model, type InferSchemaType } from 'mongoose';
import { applyApiTransform } from './toJSON.js';

const adminSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    /** Optional 10-digit mobile the admin can sign in with instead of email */
    mobile: { type: String, trim: true, default: null },
    passwordHash: { type: String, required: true, select: false },
    /** Tokens issued before this moment are rejected (set on password change) */
    passwordChangedAt: { type: Date, default: null },
    role: { type: String, enum: ['admin'], default: 'admin' },
    /** Data partition this admin works in: 'main' (real) or e.g. 'test' (sample data only) */
    workspace: { type: String, default: 'main', trim: true, match: /^[a-z0-9-]{1,32}$/ },
  },
  { timestamps: true },
);
adminSchema.index({ mobile: 1 }, { unique: true, partialFilterExpression: { mobile: { $type: 'string' } } });
applyApiTransform(adminSchema);
adminSchema.set('toJSON', {
  ...adminSchema.get('toJSON'),
  transform: (_d: unknown, ret: Record<string, unknown>) => {
    const name = String(ret.name ?? '');
    return {
      id: String(ret._id),
      name,
      email: ret.email,
      mobile: ret.mobile ?? null,
      role: ret.role,
      workspace: ret.workspace ?? 'main',
      avatarInitials: name.split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || 'A',
    };
  },
});

export type AdminDoc = InferSchemaType<typeof adminSchema>;
export const Admin = model('Admin', adminSchema);
