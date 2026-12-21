import { Schema, Types, model, type InferSchemaType } from 'mongoose';
import { applyApiTransform } from './toJSON.js';
import { workspaceScoped } from '../utils/workspace.js';

const guestSchema = new Schema(
  {
    guestCode: { type: String, required: true },
    verificationToken: { type: String, required: true, unique: true },
    fullName: { type: String, required: true, trim: true, maxlength: 60 },
    countryCode: { type: String, required: true },
    mobile: { type: String, default: '' }, // optional
    gender: { type: String, enum: ['Male', 'Female', 'Other'], required: true },
    eventId: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
    registrationDate: { type: String, required: true },
    // money in paise – amountPaid/pending/status are derived from payments by the service layer
    totalFee: { type: Number, required: true, min: 1 },
    amountPaid: { type: Number, default: 0, min: 0 },
    pendingAmount: { type: Number, default: 0, min: 0 },
    paymentStatus: { type: String, enum: ['Paid', 'Partially Paid', 'Pending'], default: 'Pending' },
    checkedInAt: { type: Date, default: null },
    /** Bumped at the start of every ledger transaction to serialize concurrent writes */
    ledgerVersion: { type: Number, default: 0, select: false },
  },
  { timestamps: true },
);
guestSchema.plugin(workspaceScoped);
guestSchema.index({ workspace: 1, guestCode: 1 }, { unique: true });
// One registration per phone number per event (race-safe duplicate check).
// Partial: guests without a mobile number never collide with each other.
guestSchema.index(
  { eventId: 1, countryCode: 1, mobile: 1 },
  { unique: true, partialFilterExpression: { mobile: { $gt: '' } } },
);
guestSchema.index({ createdAt: -1 });
applyApiTransform(guestSchema, ['totalFee', 'amountPaid', 'pendingAmount'], ['eventId']);
const guestToJSON = guestSchema.get('toJSON') as { transform: (d: unknown, r: Record<string, unknown>) => unknown };
guestSchema.set('toJSON', {
  ...guestToJSON,
  transform: (d: unknown, r: Record<string, unknown>) => {
    delete r.ledgerVersion;
    return guestToJSON.transform(d, r);
  },
});

export type GuestDoc = InferSchemaType<typeof guestSchema> & { _id: Types.ObjectId };
export const Guest = model('Guest', guestSchema);
