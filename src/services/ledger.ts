import type { ClientSession, Types } from 'mongoose';
import { Guest } from '../models/Guest.js';
import { Payment } from '../models/Payment.js';
import { ApiError } from '../utils/errors.js';
import { statusFor } from '../utils/money.js';

/**
 * Lock a guest for the current transaction. Concurrent transactions that
 * touch the same guest hit a write conflict and are retried by
 * `session.withTransaction`, so balance checks always see fresh data.
 */
export const lockGuest = async (guestId: string | Types.ObjectId, session: ClientSession) => {
  const guest = await Guest.findOneAndUpdate({ _id: guestId }, { $inc: { ledgerVersion: 1 } }, { new: true, session });
  if (!guest) throw ApiError.notFound('Guest');
  return guest;
};

/** Sum of a guest's payments in paise (optionally excluding one being edited). */
export const paidPaise = async (guestId: Types.ObjectId, session: ClientSession, excludePaymentId?: Types.ObjectId) => {
  const match: Record<string, unknown> = { guestId };
  if (excludePaymentId) match._id = { $ne: excludePaymentId };
  const [row] = await Payment.aggregate<{ total: number }>([{ $match: match }, { $group: { _id: null, total: { $sum: '$amount' } } }]).session(session);
  return row?.total ?? 0;
};

/** Recompute paid / pending / status from the payment history and persist it. */
export const recalculateGuest = async (guestId: Types.ObjectId, totalFee: number, session: ClientSession) => {
  const paid = await paidPaise(guestId, session);
  return Guest.findByIdAndUpdate(
    guestId,
    { $set: { amountPaid: paid, pendingAmount: Math.max(0, totalFee - paid), paymentStatus: statusFor(totalFee, paid) } },
    { new: true, session },
  );
};

export const latestPayment = (guestId: Types.ObjectId, session?: ClientSession) =>
  Payment.findOne({ guestId }).sort({ paymentDate: -1, createdAt: -1, _id: -1 }).session(session ?? null);
