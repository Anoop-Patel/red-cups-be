import { Schema, Types, model, type InferSchemaType } from 'mongoose';
import { applyApiTransform } from './toJSON.js';

const paymentSchema = new Schema(
  {
    transactionId: { type: String, required: true, unique: true },
    guestId: { type: Schema.Types.ObjectId, ref: 'Guest', required: true, index: true },
    guestName: { type: String, required: true },
    amount: { type: Number, required: true, min: 1 }, // paise
    method: { type: String, enum: ['Cash', 'UPI', 'Bank Transfer', 'Other'], required: true },
    paymentDate: { type: String, required: true },
    notes: { type: String, default: '', maxlength: 200 },
  },
  { timestamps: true },
);
paymentSchema.index({ paymentDate: -1, createdAt: -1 });
applyApiTransform(paymentSchema, ['amount'], ['guestId']);

export type PaymentDoc = InferSchemaType<typeof paymentSchema> & { _id: Types.ObjectId };
export const Payment = model('Payment', paymentSchema);
