import { Settings } from '../models/Settings.js';
import { requireWorkspace } from '../utils/workspace.js';

/** One settings document per workspace (_id = workspace). */
export const settingsService = {
  get: () => {
    const _id = requireWorkspace();
    return Settings.findOneAndUpdate({ _id }, { $setOnInsert: { _id } }, { upsert: true, new: true, setDefaultsOnInsert: true });
  },
  update: (patch: Record<string, unknown>) => {
    const _id = requireWorkspace();
    return Settings.findOneAndUpdate({ _id }, { $set: patch }, { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true });
  },
};
