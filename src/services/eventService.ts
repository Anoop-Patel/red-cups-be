import { Event } from '../models/Event.js';
import { Guest } from '../models/Guest.js';
import type { EventInput } from '../validation/schemas.js';
import { ApiError } from '../utils/errors.js';
import { toPaise } from '../utils/money.js';

export const eventService = {
  list: () => Event.find().sort({ date: 1, _id: 1 }),

  async getById(id: string) {
    const e = await Event.findById(id);
    if (!e) throw ApiError.notFound('Event');
    return e;
  },

  create: (input: EventInput) => Event.create({ ...input, fee: toPaise(input.fee) }),

  /** Existing guests keep the fee they registered with. */
  async update(id: string, input: EventInput) {
    const e = await Event.findByIdAndUpdate(id, { $set: { ...input, fee: toPaise(input.fee) } }, { new: true, runValidators: true });
    if (!e) throw ApiError.notFound('Event');
    return e;
  },

  async remove(id: string) {
    const e = await Event.findById(id);
    if (!e) throw ApiError.notFound('Event');
    const count = await Guest.countDocuments({ eventId: e._id });
    if (count > 0) {
      throw ApiError.conflict(
        `This event has ${count} registered guest${count > 1 ? 's' : ''}. Move or delete them before deleting the event, or close registrations instead.`,
      );
    }
    await e.deleteOne();
  },
};
