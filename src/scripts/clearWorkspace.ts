/*
 * Delete every event, guest, payment and receipt in ONE workspace and reset its numbering.
 * Admins and settings are kept. Other workspaces are untouched.
 *
 *   npm run data:clear -- --workspace main --confirm main
 *
 * --confirm must repeat the workspace name, so it can't run by accident.
 */
import { connectDb, disconnectDb } from '../config/db.js';
import { env } from '../config/env.js';
import { Counter } from '../models/Counter.js';
import { Event } from '../models/Event.js';
import { Guest } from '../models/Guest.js';
import { Payment } from '../models/Payment.js';
import { Receipt } from '../models/Receipt.js';
import { counterId } from '../utils/ids.js';
import { runInWorkspace } from '../utils/workspace.js';

const arg = (n: string) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};
const workspace = arg('workspace');
if (!workspace || !/^[a-z0-9-]{1,32}$/.test(workspace)) {
  console.error('Usage: npm run data:clear -- --workspace <name> --confirm <name>');
  process.exit(1);
}
if (arg('confirm') !== workspace) {
  console.error(`Refusing: pass --confirm ${workspace} to delete all data in workspace "${workspace}".`);
  process.exit(1);
}

(async () => {
  await connectDb();
  const result = await runInWorkspace(workspace, async () => {
    const before = { events: await Event.countDocuments(), guests: await Guest.countDocuments(), payments: await Payment.countDocuments(), receipts: await Receipt.countDocuments() };
    await Receipt.deleteMany({});
    await Payment.deleteMany({});
    await Guest.deleteMany({});
    await Event.deleteMany({});
    await Counter.deleteMany({ _id: { $in: ['guest', 'receipt', 'txn'].map((n) => counterId(n)) } });
    return before;
  });
  console.log(`Cleared workspace "${workspace}" in "${env.MONGODB_DB_NAME}": deleted ${JSON.stringify(result)}. Admins and settings kept.`);
  await disconnectDb();
})().catch(async (err) => {
  console.error(err);
  await disconnectDb();
  process.exit(1);
});
