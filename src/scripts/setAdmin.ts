/*
 * Create or update the admin from ADMIN_EMAIL / ADMIN_MOBILE / ADMIN_NAME / ADMIN_PASSWORD in .env.
 *   npm run admin:set
 * Use it to reset a forgotten password. Existing sessions are signed out.
 */
import { connectDb, disconnectDb } from '../config/db.js';
import { env } from '../config/env.js';
import { authService } from '../services/authService.js';

(async () => {
  await connectDb();
  const result = await authService.upsertEnvAdmin();
  console.log(`Admin ${result}: ${env.ADMIN_EMAIL}${env.ADMIN_MOBILE ? ` / ${env.ADMIN_MOBILE}` : ''}`);
  await disconnectDb();
})().catch(async (err) => {
  console.error(err);
  await disconnectDb();
  process.exit(1);
});
