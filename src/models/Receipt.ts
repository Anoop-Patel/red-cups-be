import { Schema, Types, model, type InferSchemaType } from 'mongoose';
import { applyApiTransform } from './toJSON.js';
import { workspaceScoped } from '../utils/workspace.js';

/** Immutable snapshot of a guest's account at the time it was issued. */
const receiptSchema = new Schema(
  {
    receiptNo: { type: String, required: true },
    guestId: { type: Schema.Types.ObjectId, ref: 'Guest', required: true, index: true },
    verificationToken: { type: String, required: true },
    guestName: String,
    guestCode: String,
    countryCode: String,
    mobile: String,
    gender: String,
    eventId: { type: Schema.Types.ObjectId, ref: 'Event' },
    eventName: String,
    eventDate: String,
    eventVenue: String,
    registrationDate: String,
    totalFee: Number,
    amountPaid: Number,
    pendingAmount: Number,
    paymentStatus: String,
    paymentId: { type: Schema.Types.ObjectId, default: null },
    transactionId: { type: String, default: null },
    paymentDate: { type: String, default: null },
    paymentAmount: { type: Number, default: null },
    paymentMethod: { type: String, default: null },
    generatedAt: { type: Date, required: true },
  },
  { versionKey: false },
);
receiptSchema.plugin(workspaceScoped);
receiptSchema.index({ workspace: 1, receiptNo: 1 }, { unique: true });
receiptSchema.index({ guestId: 1, generatedAt: -1 });
applyApiTransform(receiptSchema, ['totalFee', 'amountPaid', 'pendingAmount', 'paymentAmount'], ['guestId', 'eventId', 'paymentId']);

export type ReceiptDoc = InferSchemaType<typeof receiptSchema> & { _id: Types.ObjectId };
export const Receipt = model('Receipt', receiptSchema);
