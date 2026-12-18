import { Types, type ClientSession } from 'mongoose';
import { Event } from '../models/Event.js';
import { Guest } from '../models/Guest.js';
import { Payment } from '../models/Payment.js';
import { Receipt } from '../models/Receipt.js';
import type { GuestCreateInput, GuestUpdateInput } from '../validation/schemas.js';
import { ApiError } from '../utils/errors.js';
import { newVerificationToken, nextSequence, sequenceId } from '../utils/ids.js';
import { formatInr, statusFor, toPaise, toRupees } from '../utils/money.js';
import { withTransaction } from '../utils/transaction.js';
import { lockGuest, recalculateGuest } from './ledger.js';
import { generateReceipt } from './receiptService.js';

const assertEventOpen = async (eventId: string, session: ClientSession) => {
  const event = await Event.findById(eventId).session(session);
  if (!event) throw ApiError.badRequest('Selected event no longer exists', { eventId: 'Select an event' });
  if (event.registrationStatus === 'Closed') {
    throw ApiError.badRequest('Registrations are closed for this event', { eventId: 'Registrations are closed' });
  }
  return event;
};

/** Turn a unique-index violation into a friendly "already registered" error. */
const duplicateGuard = async <T>(input: { eventId: string; countryCode: string; mobile: string }, work: () => Promise<T>) => {
  try {
    return await work();
  } catch (err) {
    if ((err as { code?: number })?.code === 11000 && /eventId_1_countryCode_1_mobile_1/.test(String((err as Error).message))) {
      const dup = await Guest.findOne({ eventId: input.eventId, countryCode: input.countryCode, mobile: input.mobile });
      const msg = `Already registered for this event${dup ? ` (${dup.fullName})` : ''}`;
      throw ApiError.conflict(msg, { mobile: msg });
    }
    throw err;
  }
};

export const guestService = {
  list: () => Guest.find().sort({ createdAt: -1, _id: -1 }),

  async getById(id: string) {
    const g = await Guest.findById(id);
    if (!g) throw ApiError.notFound('Guest');
    return g;
  },

  /** Register a guest, record the optional first installment and issue the first receipt. */
  async create(input: GuestCreateInput) {
    return duplicateGuard(input, () =>
      withTransaction(async (session) => {
        await assertEventOpen(input.eventId, session);
        const totalFee = toPaise(input.totalFee);
        const [guest] = await Guest.create(
          [
            {
              guestCode: sequenceId('RCG', await nextSequence('guest')),
              verificationToken: newVerificationToken(),
              fullName: input.fullName,
              countryCode: input.countryCode,
              mobile: input.mobile,
              gender: input.gender,
              eventId: new Types.ObjectId(input.eventId),
              registrationDate: input.registrationDate,
              totalFee,
              amountPaid: 0,
              pendingAmount: totalFee,
              paymentStatus: 'Pending',
            },
          ],
          { session },
        );
        if (input.initialPayment > 0) {
          await Payment.create(
            [
              {
                transactionId: sequenceId('TXN', await nextSequence('txn'), 4),
                guestId: guest._id,
                guestName: guest.fullName,
                amount: toPaise(input.initialPayment),
                method: input.initialPaymentMethod,
                paymentDate: input.registrationDate,
                notes: 'Initial payment at registration',
              },
            ],
            { session },
          );
        }
        const updated = await recalculateGuest(guest._id, totalFee, session);
        const receipt = await generateReceipt(guest._id, session);
        return { guest: updated!, receipt };
      }),
    );
  },

  /** Update details/fee. Payments are managed separately. */
  async update(id: string, input: GuestUpdateInput) {
    return duplicateGuard(input, () =>
      withTransaction(async (session) => {
        const guest = await lockGuest(id, session);
        if (String(guest.eventId) !== input.eventId) await assertEventOpen(input.eventId, session);
        const totalFee = toPaise(input.totalFee);
        if (totalFee < guest.amountPaid) {
          const msg = `Fee cannot be less than the amount already paid (${formatInr(toRupees(guest.amountPaid))})`;
          throw ApiError.badRequest(msg, { totalFee: msg });
        }
        guest.set({
          fullName: input.fullName,
          countryCode: input.countryCode,
          mobile: input.mobile,
          gender: input.gender,
          eventId: new Types.ObjectId(input.eventId),
          registrationDate: input.registrationDate,
          totalFee,
          pendingAmount: Math.max(0, totalFee - guest.amountPaid),
          paymentStatus: statusFor(totalFee, guest.amountPaid),
        });
        await guest.save({ session });
        // keep the denormalised name on payment records in sync
        await Payment.updateMany({ guestId: guest._id }, { $set: { guestName: guest.fullName } }, { session });
        return guest;
      }),
    );
  },

  /** Delete a guest together with their payments and receipts. */
  async remove(id: string) {
    await withTransaction(async (session) => {
      const guest = await lockGuest(id, session);
      await Payment.deleteMany({ guestId: guest._id }, { session });
      await Receipt.deleteMany({ guestId: guest._id }, { session });
      await Guest.deleteOne({ _id: guest._id }, { session });
    });
  },

  /** Event-day check-in. Atomic: a guest can only be checked in once. */
  async checkIn(id: string) {
    const g = await Guest.findOneAndUpdate({ _id: id, checkedInAt: null }, { $set: { checkedInAt: new Date() } }, { new: true });
    if (g) return g;
    const exists = await Guest.findById(id);
    if (!exists) throw ApiError.notFound('Guest');
    throw ApiError.conflict(`${exists.fullName} is already checked in`);
  },

  async undoCheckIn(id: string) {
    const g = await Guest.findOneAndUpdate({ _id: id, checkedInAt: { $ne: null } }, { $set: { checkedInAt: null } }, { new: true });
    if (g) return g;
    const exists = await Guest.findById(id);
    if (!exists) throw ApiError.notFound('Guest');
    throw ApiError.conflict(`${exists.fullName} is not checked in`);
  },
};
