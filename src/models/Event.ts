import { Schema, model, type InferSchemaType } from 'mongoose';
import { applyApiTransform } from './toJSON.js';
import { workspaceScoped } from '../utils/workspace.js';

const eventSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    date: { type: String, required: true }, // yyyy-mm-dd
    venue: { type: String, required: true, trim: true, maxlength: 160 },
    fee: { type: Number, required: true, min: 1 }, // paise
    description: { type: String, default: '', trim: true, maxlength: 1000 },
    chiefGuest: { type: String, default: '', trim: true, maxlength: 100 },
    registrationStatus: { type: String, enum: ['Open', 'Closed'], default: 'Open' },
  },
  { timestamps: true },
);
eventSchema.plugin(workspaceScoped);
eventSchema.index({ workspace: 1, date: 1 });
applyApiTransform(eventSchema, ['fee']);

export type EventDoc = InferSchemaType<typeof eventSchema>;
export const Event = model('Event', eventSchema);
