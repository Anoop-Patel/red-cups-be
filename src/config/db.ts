import mongoose from 'mongoose';
import { env, isServerless } from './env.js';

export const connectDb = async (dbName: string = env.MONGODB_DB_NAME) => {
  if (mongoose.connection.readyState === 1) return mongoose.connection;
  mongoose.set('strictQuery', true);
  await mongoose.connect(env.MONGODB_URI, { dbName, serverSelectionTimeoutMS: isServerless ? 8000 : 15000 });
  await migrateToWorkspaces();
  // Build unique indexes before serving traffic – they enforce business rules
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
  return mongoose.connection;
};

/**
 * One-off, idempotent upgrade for data created before workspaces existed:
 * everything without a workspace belongs to the real "main" workspace.
 */
const migrateToWorkspaces = async () => {
  const db = mongoose.connection.db!;
  const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));
  for (const name of ['events', 'guests', 'payments', 'receipts']) {
    if (existing.has(name)) await db.collection(name).updateMany({ workspace: { $exists: false } }, { $set: { workspace: 'main' } });
  }
  if (existing.has('admins')) await db.collection('admins').updateMany({ workspace: { $exists: false } }, { $set: { workspace: 'main' } });
  if (existing.has('counters')) {
    const counters = db.collection<{ _id: string; seq: number }>('counters');
    for (const c of await counters.find({ _id: { $not: /:/ } }).toArray()) {
      await counters.updateOne({ _id: `main:${c._id}` }, { $max: { seq: c.seq } }, { upsert: true });
      await counters.deleteOne({ _id: c._id });
    }
  }
  if (existing.has('settings')) {
    const settings = db.collection<{ _id: string }>('settings');
    const legacy = await settings.findOne({ _id: 'app' });
    if (legacy) {
      if (!(await settings.findOne({ _id: 'main' }))) await settings.insertOne({ ...legacy, _id: 'main' });
      await settings.deleteOne({ _id: 'app' });
    }
  }
};

export const disconnectDb = () => mongoose.disconnect();
