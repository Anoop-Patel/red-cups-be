import type { ClientSession, Types } from 'mongoose';
import { Event } from '../models/Event.js';
import { Guest, type GuestDoc } from '../models/Guest.js';
import type { PaymentDoc } from '../models/Payment.js';
import { Receipt, type ReceiptDoc } from '../models/Receipt.js';
import { ApiError } from '../utils/errors.js';
import { nextSequence, sequenceId } from '../utils/ids.js';
import { latestPayment } from './ledger.js';
import { runUnscoped } from '../utils/workspace.js';

export const isReceiptOutdated = (r: ReceiptDoc, g: GuestDoc, last: PaymentDoc | null) =>
  r.totalFee !== g.totalFee ||
  r.amountPaid !== g.amountPaid ||
  r.guestName !== g.fullName ||
  r.mobile !== g.mobile ||
  r.countryCode !== g.countryCode ||
  r.gender !== g.gender ||
  String(r.eventId) !== String(g.eventId) ||
  String(r.paymentId ?? '') !== String(last?._id ?? '');

/** Create an immutable receipt snapshot for the guest's current account. */
export const generateReceipt = async (guestId: Types.ObjectId, session?: ClientSession) => {
  const guest = await Guest.findById(guestId).session(session ?? null);
  if (!guest) throw ApiError.notFound('Guest');
  const [event, last] = await Promise.all([Event.findById(guest.eventId).session(session ?? null), latestPayment(guest._id, session)]);
  const receiptNo = sequenceId('RC', await nextSequence('receipt'), 4);
  const [receipt] = await Receipt.create(
    [
      {
        receiptNo,
        guestId: guest._id,
        verificationToken: guest.verificationToken,
        guestName: guest.fullName,
        guestCode: guest.guestCode,
        countryCode: guest.countryCode,
        mobile: guest.mobile,
        gender: guest.gender,
        eventId: guest.eventId,
        eventName: event?.name ?? 'Event',
        eventDate: event?.date ?? '',
        eventVenue: event?.venue ?? '',
        registrationDate: guest.registrationDate,
        totalFee: guest.totalFee,
        amountPaid: guest.amountPaid,
        pendingAmount: guest.pendingAmount,
        paymentStatus: guest.paymentStatus,
        paymentId: last?._id ?? null,
        transactionId: last?.transactionId ?? null,
        paymentDate: last?.paymentDate ?? null,
        paymentAmount: last?.amount ?? null,
        paymentMethod: last?.method ?? null,
        generatedAt: new Date(),
      },
    ],
    { session },
  );
  return receipt;
};

export const receiptService = {
  list: (guestId?: string) => Receipt.find(guestId ? { guestId } : {}).sort({ generatedAt: -1, _id: -1 }),

  async getById(id: string) {
    const r = await Receipt.findById(id);
    if (!r) throw ApiError.notFound('Receipt');
    return r;
  },

  async generate(guestId: string) {
    const guest = await Guest.findById(guestId);
    if (!guest) throw ApiError.notFound('Guest');
    return generateReceipt(guest._id);
  },

  /** Latest receipt if it still matches the account, otherwise a fresh one. */
  async ensureCurrent(guestId: string) {
    const guest = await Guest.findById(guestId);
    if (!guest) throw ApiError.notFound('Guest');
    const [latest, last] = await Promise.all([
      Receipt.findOne({ guestId: guest._id }).sort({ generatedAt: -1, _id: -1 }),
      latestPayment(guest._id),
    ]);
    if (latest && !isReceiptOutdated(latest, guest, last)) return { receipt: latest, created: false };
    return { receipt: await generateReceipt(guest._id), created: true };
  },

  /** Public QR verification – returns only what door staff need. */
  verify(token: string) {
    // Tokens are random and globally unique, so this public lookup spans workspaces
    return runUnscoped(() => receiptService.verifyUnscoped(token));
  },

  async verifyUnscoped(token: string) {
    if (!/^[A-F0-9]{8,64}$/i.test(token)) throw ApiError.notFound('Registration');
    const guest = await Guest.findOne({ verificationToken: token.toUpperCase() });
    if (!guest) throw ApiError.notFound('Registration');
    const [event, receipt] = await Promise.all([
      Event.findOne({ _id: guest.eventId, workspace: guest.get('workspace') }),
      Receipt.findOne({ guestId: guest._id, workspace: guest.get('workspace') }).sort({ generatedAt: -1, _id: -1 }),
    ]);
    const m = guest.mobile;
    return {
      guest: {
        fullName: guest.fullName,
        guestCode: guest.guestCode,
        maskedMobile: m ? `${guest.countryCode} ${m.slice(0, 2)}${'X'.repeat(Math.max(0, m.length - 5))}${m.slice(-3)}` : '',
        paymentStatus: guest.paymentStatus,
        amountPaid: guest.amountPaid / 100,
        pendingAmount: guest.pendingAmount / 100,
        checkedInAt: guest.checkedInAt ? guest.checkedInAt.toISOString() : null,
      },
      event: event ? { name: event.name, date: event.date, venue: event.venue, ...(event.chiefGuest ? { chiefGuest: event.chiefGuest } : {}) } : null,
      receipt: receipt ? { receiptNo: receipt.receiptNo, generatedAt: receipt.generatedAt.toISOString() } : null,
    };
  },
};
