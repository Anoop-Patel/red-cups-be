import { Settings } from '../models/Settings.js';

export const settingsService = {
  get: () => Settings.findOneAndUpdate({ _id: 'app' }, { $setOnInsert: { _id: 'app' } }, { upsert: true, new: true, setDefaultsOnInsert: true }),
  update: (patch: Record<string, unknown>) =>
    Settings.findOneAndUpdate({ _id: 'app' }, { $set: patch }, { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true }),
};
