import type { Schema } from 'mongoose';
import { toRupees } from '../utils/money.js';

/**
 * Shapes documents for the API: `_id` → `id`, ObjectId refs → strings,
 * integer paise → rupees. Matches the frontend's TypeScript interfaces.
 */
export const applyApiTransform = (schema: Schema, moneyFields: string[] = [], refFields: string[] = []) => {
  schema.set('toJSON', {
    virtuals: false,
    versionKey: false,
    transform: (_doc, ret: Record<string, unknown>) => {
      ret.id = String(ret._id);
      delete ret._id;
      delete ret.workspace;
      for (const f of moneyFields) if (typeof ret[f] === 'number') ret[f] = toRupees(ret[f] as number);
      for (const f of refFields) if (ret[f] != null) ret[f] = String(ret[f]);
      for (const k of ['createdAt', 'updatedAt', 'generatedAt', 'checkedInAt']) {
        if (ret[k] instanceof Date) ret[k] = (ret[k] as Date).toISOString();
      }
      return ret;
    },
  });
};
