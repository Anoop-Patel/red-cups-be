import mongoose from 'mongoose';
import { afterAll, beforeAll } from 'vitest';

process.env.NODE_ENV = 'test';

const { env } = await import('../src/config/env.js');
await import('../src/models/Admin.js');
await import('../src/models/Counter.js');
await import('../src/models/Event.js');
await import('../src/models/Guest.js');
await import('../src/models/Payment.js');
await import('../src/models/Receipt.js');
await import('../src/models/Settings.js');

if (env.MONGODB_TEST_DB_NAME === env.MONGODB_DB_NAME) {
  throw new Error('MONGODB_TEST_DB_NAME must differ from MONGODB_DB_NAME – tests drop their database.');
}

beforeAll(async () => {
  await mongoose.connect(env.MONGODB_URI, { dbName: env.MONGODB_TEST_DB_NAME, serverSelectionTimeoutMS: 20000 });
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.createCollection().then(() => m.syncIndexes())));
  const { authService } = await import('../src/services/authService.js');
  await authService.ensureAdmin();
}, 60_000);

afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}, 60_000);
