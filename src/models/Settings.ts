import { Schema, model } from 'mongoose';

const settingsSchema = new Schema(
  {
    _id: { type: String, required: true }, // = workspace
    organizationName: { type: String, default: 'Red Cups', maxlength: 60 },
    contactPhone: { type: String, default: '+91 98765 00000', maxlength: 30 },
    contactEmail: { type: String, default: 'hello@redcups.in', maxlength: 120 },
    defaultCountryCode: { type: String, default: '+91' },
    receiptFooterNote: {
      type: String,
      default: 'Please keep your digital receipt and QR code for event verification.',
      maxlength: 300,
    },
  },
  { versionKey: false, timestamps: true },
);
settingsSchema.set('toJSON', {
  transform: (_d, ret: Record<string, unknown>) => {
    delete ret._id;
    delete ret.createdAt;
    delete ret.updatedAt;
    return ret;
  },
});

export const Settings = model('Settings', settingsSchema);
