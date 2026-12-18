import { Types } from 'mongoose';
import { Payment } from '../models/Payment.js';
import type { PaymentCreateInput, PaymentUpdateInput } from '../validation/schemas.js';
import { ApiError } from '../utils/errors.js';
import { nextSequence, sequenceId } from '../utils/ids.js';
import { formatInr, toPaise, toRupees } from '../utils/money.js';
import { withTransaction } from '../utils/transaction.js';
import { lockGuest, paidPaise, recalculateGuest } from './ledger.js';
import { generateReceipt } from './receiptService.js';

const assertWithinBalance = (amountPaise: number, maxPaise: number, editing: boolean) => {
  if (maxPaise <= 0 && !editing) throw ApiError.badRequest('This guest has already paid in full', { amount: 'This guest has already paid in full' });
  if (amountPaise > maxPaise) {
    const msg = `Cannot exceed the pending amount of ${formatInr(toRupees(maxPaise))}`;
    throw ApiError.badRequest(msg, { amount: msg });
  }
};

export const paymentService = {
  list: (filter: { guestId?: string; limit?: number; offset?: number } = {}) => {
    const q = Payment.find(filter.guestId ? { guestId: filter.guestId } : {}).sort({ paymentDate: -1, createdAt: -1, _id: -1 });
    if (filter.offset) q.skip(filter.offset);
    if (filter.limit) q.limit(filter.limit);
    return q;
  },

  /** Record an installment, update the balance and issue a receipt – atomically. */
  async create(input: PaymentCreateInput) {
    const amount = toPaise(input.amount);
    return withTransaction(async (session) => {
      const guest = await lockGuest(input.guestId, session);
      const paid = await paidPaise(guest._id, session);
      assertWithinBalance(amount, guest.totalFee - paid, false);
      const [payment] = await Payment.create(
        [
          {
            transactionId: sequenceId('TXN', await nextSequence('txn'), 4),
            guestId: guest._id,
            guestName: guest.fullName,
            amount,
            method: input.method,
            paymentDate: input.paymentDate,
            notes: input.notes,
          },
        ],
        { session },
      );
      const updated = await recalculateGuest(guest._id, guest.totalFee, session);
      const receipt = await generateReceipt(guest._id, session);
      return { payment, guest: updated!, receipt };
    });
  },

  /** Correct a payment. It always stays with the same guest. */
  async update(id: string, input: PaymentUpdateInput) {
    const amount = toPaise(input.amount);
    return withTransaction(async (session) => {
      const existing = await Payment.findById(id).session(session);
      if (!existing) throw ApiError.notFound('Payment');
      const guest = await lockGuest(existing.guestId, session);
      const others = await paidPaise(guest._id, session, existing._id);
      assertWithinBalance(amount, guest.totalFee - others, true);
      existing.set({ amount, method: input.method, paymentDate: input.paymentDate, notes: input.notes });
      await existing.save({ session });
      const updated = await recalculateGuest(guest._id, guest.totalFee, session);
      return { payment: existing, guest: updated!, receipt: null };
    });
  },

  /** Delete an incorrect entry and recalculate the balance. */
  async remove(id: string) {
    return withTransaction(async (session) => {
      const existing = await Payment.findById(id).session(session);
      if (!existing) throw ApiError.notFound('Payment');
      const guest = await lockGuest(existing.guestId, session);
      await Payment.deleteOne({ _id: existing._id }, { session });
      return recalculateGuest(guest._id, guest.totalFee, session);
    });
  },
};

export const isObjectId = (v: unknown) => typeof v === 'string' && Types.ObjectId.isValid(v);
