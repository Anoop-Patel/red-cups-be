import { randomBytes } from 'node:crypto';
import { Counter } from '../models/Counter.js';
import { requireWorkspace } from './workspace.js';

/** Opaque, unguessable QR token – contains no personal data. */
export const newVerificationToken = () => randomBytes(12).toString('hex').toUpperCase();

export const counterId = (name: string, workspace = requireWorkspace()) => `${workspace}:${name}`;

/** Atomic, gap-tolerant, per-workspace sequence (safe under concurrent requests). */
export const nextSequence = async (name: 'guest' | 'receipt' | 'txn'): Promise<number> => {
  const doc = await Counter.findOneAndUpdate({ _id: counterId(name) }, { $inc: { seq: 1 } }, { upsert: true, new: true });
  return doc!.seq;
};

export const sequenceId = (prefix: string, seq: number, width = 3, year = new Date().getFullYear()) =>
  `${prefix}-${year}-${String(seq).padStart(width, '0')}`;
