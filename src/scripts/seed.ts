/*
 * Seeds demo data (4 events, 24 guests, payments, receipts) into a workspace.
 *   npm run seed                              – "main", only if it has no events/guests yet
 *   npm run seed -- --reset                   – wipe that workspace's data first
 *   npm run seed -- --workspace test --reset  – reload the test workspace's sample data
 * Also creates the env admin (ADMIN_*) when no admin exists.
 * Dates are relative to today so dashboards always show recent activity.
 */
import { Types } from 'mongoose';
import { connectDb, disconnectDb } from '../config/db.js';
import { env } from '../config/env.js';
import { Counter } from '../models/Counter.js';
import { Event } from '../models/Event.js';
import { Guest } from '../models/Guest.js';
import { Payment } from '../models/Payment.js';
import { Receipt } from '../models/Receipt.js';
import { authService } from '../services/authService.js';
import { settingsService } from '../services/settingsService.js';
import { addDays, todayIST } from '../utils/dates.js';
import { counterId, newVerificationToken, sequenceId } from '../utils/ids.js';
import { DEFAULT_WORKSPACE, runInWorkspace } from '../utils/workspace.js';
import { statusFor, toPaise } from '../utils/money.js';

type Method = 'Cash' | 'UPI' | 'Bank Transfer' | 'Other';
type Gender = 'Male' | 'Female' | 'Other';

const EVENTS = [
  { name: 'Red Cups New Year Bash 2027', offset: 13, venue: 'The Grand Terrace, Bandra West, Mumbai', fee: 2500, description: 'Countdown party with live DJ, dinner buffet and midnight fireworks view.', open: true },
  { name: 'Red Cups Winter Social', offset: 4, venue: 'Olive Courtyard, Koramangala, Bengaluru', fee: 1500, description: 'An evening of games, acoustic music and winter cocktails.', open: true },
  { name: 'Red Cups Holi Fest 2027', offset: 85, venue: 'Riverside Lawns, Pune', fee: 1200, description: 'Organic colours, dhol, thandai and street food stalls.', open: true },
  { name: 'Red Cups Diwali Night 2026', offset: -55, venue: 'Lotus Banquets, Andheri East, Mumbai', fee: 2000, description: 'Festive dinner, cultural performances and diya decoration.', open: false },
];

const GUESTS: { name: string; gender: Gender; mobile: string; event: number; regOffset: number; pays: [number, number, Method][] }[] = [
  { name: 'Rahul Sharma', gender: 'Male', mobile: '9876543210', event: 0, regOffset: 1, pays: [[1000, 1, 'UPI']] },
  { name: 'Priya Iyer', gender: 'Female', mobile: '9820012345', event: 0, regOffset: 12, pays: [[1500, 12, 'UPI'], [1000, 3, 'Cash']] },
  { name: 'Arjun Mehta', gender: 'Male', mobile: '9811122233', event: 0, regOffset: 11, pays: [[2500, 11, 'Bank Transfer']] },
  { name: 'Sneha Kulkarni', gender: 'Female', mobile: '9922334455', event: 0, regOffset: 10, pays: [] },
  { name: 'Vikram Singh', gender: 'Male', mobile: '9765432109', event: 0, regOffset: 9, pays: [[500, 9, 'Cash'], [500, 5, 'Cash'], [500, 2, 'UPI']] },
  { name: 'Ananya Reddy', gender: 'Female', mobile: '9848012345', event: 0, regOffset: 8, pays: [[2500, 8, 'UPI']] },
  { name: 'Kabir Khan', gender: 'Male', mobile: '9890123456', event: 0, regOffset: 7, pays: [[1200, 7, 'UPI']] },
  { name: 'Aisha Patel', gender: 'Female', mobile: '9712345678', event: 0, regOffset: 6, pays: [] },
  { name: 'Sam Fernandes', gender: 'Other', mobile: '9833445566', event: 0, regOffset: 4, pays: [[2500, 4, 'Cash']] },
  { name: 'Rohan Das', gender: 'Male', mobile: '9830098300', event: 0, regOffset: 0, pays: [[800, 0, 'UPI']] },
  { name: 'Meera Nair', gender: 'Female', mobile: '9447012345', event: 1, regOffset: 14, pays: [[1500, 14, 'UPI']] },
  { name: 'Aditya Joshi', gender: 'Male', mobile: '9561234567', event: 1, regOffset: 13, pays: [[750, 13, 'Cash'], [750, 6, 'UPI']] },
  { name: 'Kavya Menon', gender: 'Female', mobile: '9895098950', event: 1, regOffset: 10, pays: [[500, 10, 'UPI']] },
  { name: 'Ishaan Gupta', gender: 'Male', mobile: '9810198101', event: 1, regOffset: 8, pays: [] },
  { name: 'Riya Banerjee', gender: 'Female', mobile: '9831112223', event: 1, regOffset: 5, pays: [[1500, 5, 'Bank Transfer']] },
  { name: 'Alex Thomas', gender: 'Other', mobile: '9746012345', event: 1, regOffset: 3, pays: [[1000, 3, 'UPI']] },
  { name: 'Neha Agarwal', gender: 'Female', mobile: '9829012345', event: 2, regOffset: 6, pays: [[600, 6, 'UPI']] },
  { name: 'Karan Malhotra', gender: 'Male', mobile: '9915012345', event: 2, regOffset: 4, pays: [] },
  { name: 'Pooja Desai', gender: 'Female', mobile: '9825012345', event: 2, regOffset: 2, pays: [[1200, 2, 'Cash']] },
  { name: 'Siddharth Rao', gender: 'Male', mobile: '9900112233', event: 2, regOffset: 1, pays: [[400, 1, 'UPI']] },
  { name: 'Tanvi Shah', gender: 'Female', mobile: '9898012345', event: 3, regOffset: 75, pays: [[2000, 75, 'UPI']] },
  { name: 'Manish Yadav', gender: 'Male', mobile: '9415012345', event: 3, regOffset: 72, pays: [[1000, 72, 'Cash'], [1000, 60, 'Cash']] },
  { name: 'Divya Pillai', gender: 'Female', mobile: '9495012345', event: 3, regOffset: 70, pays: [[1500, 70, 'UPI']] },
  { name: 'Harsh Vardhan', gender: 'Male', mobile: '9958012345', event: 3, regOffset: 68, pays: [[2000, 68, 'Bank Transfer']] },
];

/** Must run inside runInWorkspace(): every query and insert is scoped to it. */
export const seedDemoData = async ({ reset = false } = {}) => {
  const counterIds = ['guest', 'receipt', 'txn'].map((n) => counterId(n));
  if (reset) {
    await Promise.all([Event.deleteMany({}), Guest.deleteMany({}), Payment.deleteMany({}), Receipt.deleteMany({}), Counter.deleteMany({ _id: { $in: counterIds } })]);
  } else if ((await Event.countDocuments()) || (await Guest.countDocuments())) {
    return { skipped: true as const };
  }

  const today = todayIST();
  const at = (iso: string, hour = 11) => new Date(`${iso}T${String(hour).padStart(2, '0')}:30:00.000Z`);

  const events = EVENTS.map((e) => ({
    _id: new Types.ObjectId(),
    name: e.name,
    date: addDays(today, e.offset),
    venue: e.venue,
    fee: toPaise(e.fee),
    description: e.description,
    registrationStatus: e.open ? 'Open' : 'Closed',
    createdAt: at(addDays(today, -90)),
    updatedAt: at(addDays(today, -90)),
  }));

  const guests: Record<string, unknown>[] = [];
  const payments: Record<string, unknown>[] = [];
  const receipts: Record<string, unknown>[] = [];
  let txn = 0;

  GUESTS.forEach((g, i) => {
    const event = events[g.event];
    const guestId = new Types.ObjectId();
    const regDate = addDays(today, -g.regOffset);
    const own = g.pays.map(([amount, off, method], k) => {
      txn += 1;
      const date = addDays(today, -off);
      return {
        _id: new Types.ObjectId(),
        transactionId: sequenceId('TXN', txn, 4),
        guestId,
        guestName: g.name,
        amount: toPaise(amount),
        method,
        paymentDate: date,
        notes: k === 0 ? 'Initial payment at registration' : `Installment ${k + 1}`,
        createdAt: at(date, 10 + k),
        updatedAt: at(date, 10 + k),
      };
    });
    const paid = own.reduce((s, p) => s + p.amount, 0);
    const last = own.at(-1) ?? null;
    const token = newVerificationToken();
    const guest = {
      _id: guestId,
      guestCode: sequenceId('RCG', i + 1),
      verificationToken: token,
      fullName: g.name,
      countryCode: '+91',
      mobile: g.mobile,
      gender: g.gender,
      eventId: event._id,
      registrationDate: regDate,
      totalFee: event.fee,
      amountPaid: paid,
      pendingAmount: Math.max(0, event.fee - paid),
      paymentStatus: statusFor(event.fee, paid),
      checkedInAt: event.date < today && i % 4 !== 3 ? at(event.date, 14 + (i % 4)) : null,
      createdAt: at(regDate, 9),
      updatedAt: at(last?.paymentDate ?? regDate, 12),
    };
    guests.push(guest);
    payments.push(...own);
    receipts.push({
      receiptNo: sequenceId('RC', i + 1, 4),
      guestId,
      verificationToken: token,
      guestName: g.name,
      guestCode: guest.guestCode,
      countryCode: '+91',
      mobile: g.mobile,
      gender: g.gender,
      eventId: event._id,
      eventName: event.name,
      eventDate: event.date,
      eventVenue: event.venue,
      registrationDate: regDate,
      totalFee: guest.totalFee,
      amountPaid: paid,
      pendingAmount: guest.pendingAmount,
      paymentStatus: guest.paymentStatus,
      paymentId: last?._id ?? null,
      transactionId: last?.transactionId ?? null,
      paymentDate: last?.paymentDate ?? null,
      paymentAmount: last?.amount ?? null,
      paymentMethod: last?.method ?? null,
      generatedAt: guest.updatedAt,
    });
  });

  // insertMany with timestamps:false keeps the back-dated createdAt values
  await Event.insertMany(events, { timestamps: false } as never);
  await Guest.insertMany(guests, { timestamps: false } as never);
  await Payment.insertMany(payments, { timestamps: false } as never);
  await Receipt.insertMany(receipts);
  await Counter.bulkWrite(
    ([
      ['guest', GUESTS.length],
      ['receipt', receipts.length],
      ['txn', txn],
    ] as [string, number][]).map(([name, seq]) => ({ updateOne: { filter: { _id: counterId(name) }, update: { $max: { seq } }, upsert: true } })),
  );
  return { skipped: false as const, events: events.length, guests: guests.length, payments: payments.length, receipts: receipts.length };
};

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop()!);
if (isMain) {
  const reset = process.argv.includes('--reset');
  const wsArg = process.argv.indexOf('--workspace');
  const workspace = wsArg > -1 ? process.argv[wsArg + 1] : DEFAULT_WORKSPACE;
  if (!workspace || !/^[a-z0-9-]{1,32}$/.test(workspace)) throw new Error('--workspace must be lowercase letters, digits or hyphens');
  if (workspace === DEFAULT_WORKSPACE && !process.argv.includes('--allow-main')) {
    console.error('Refusing to load demo data into the real "main" workspace. Use --workspace test, or add --allow-main if you really mean it.');
    process.exit(1);
  }
  (async () => {
    await connectDb();
    const created = await authService.ensureAdmin();
    const result = await runInWorkspace(workspace, async () => {
      await settingsService.get();
      return seedDemoData({ reset });
    });
    console.log(created ? `Admin created: ${env.ADMIN_EMAIL}` : 'Admin account already exists');
    console.log(result.skipped ? 'Data already present – nothing seeded (use --reset to replace it).' : `Seeded ${JSON.stringify(result)} into workspace "${workspace}" of "${env.MONGODB_DB_NAME}"`);
    await disconnectDb();
  })().catch(async (err) => {
    console.error(err);
    await disconnectDb();
    process.exit(1);
  });
}
