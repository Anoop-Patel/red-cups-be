/*
 * Create or update an admin. Existing sessions of that admin are signed out.
 *
 *   npm run admin:set
 *     → the admin from ADMIN_EMAIL / ADMIN_MOBILE / ADMIN_NAME / ADMIN_PASSWORD (workspace "main").
 *       Use it to reset a forgotten password.
 *
 *   npm run admin:set -- --email test@redcups.in --mobile 9000000000 --name "Test Admin" \
 *                        --workspace test --password-env TEST_ADMIN_PASSWORD [--seed]
 *     → any other admin. The password is read from the named environment variable so it
 *       doesn't end up in shell history. --seed loads sample data into an empty workspace.
 */
import { connectDb, disconnectDb } from '../config/db.js';
import { env } from '../config/env.js';
import { authService } from '../services/authService.js';
import { settingsService } from '../services/settingsService.js';
import { DEFAULT_WORKSPACE, runInWorkspace } from '../utils/workspace.js';
import { seedDemoData } from './seed.js';

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};

const custom = !!arg('email') || !!arg('mobile');
const passwordEnv = arg('password-env');
const input = custom
  ? {
      email: arg('email') ?? '',
      mobile: arg('mobile') ?? null,
      name: arg('name') ?? 'Admin',
      workspace: arg('workspace') ?? DEFAULT_WORKSPACE,
      password: passwordEnv ? process.env[passwordEnv] ?? '' : '',
    }
  : { email: env.ADMIN_EMAIL, mobile: env.ADMIN_MOBILE ?? null, name: env.ADMIN_NAME, workspace: DEFAULT_WORKSPACE, password: env.ADMIN_PASSWORD };

const fail = (msg: string) => {
  console.error(msg);
  process.exit(1);
};
if (!/^\S+@\S+\.\S+$/.test(input.email)) fail('--email is required and must be valid');
if (input.mobile && !/^[6-9]\d{9}$/.test(input.mobile)) fail('--mobile must be a 10-digit Indian mobile number');
if (!/^[a-z0-9-]{1,32}$/.test(input.workspace)) fail('--workspace must be lowercase letters, digits or hyphens');
if (input.password.length < 6) fail(custom ? 'Set the password in the env variable named by --password-env (min 6 characters)' : 'ADMIN_PASSWORD must be at least 6 characters');

(async () => {
  await connectDb();
  const result = await authService.upsertAdmin(input);
  console.log(`Admin ${result}: ${input.email}${input.mobile ? ` / ${input.mobile}` : ''} → workspace "${input.workspace}"`);
  if (process.argv.includes('--seed')) {
    const seeded = await runInWorkspace(input.workspace, async () => {
      await settingsService.update({ organizationName: input.workspace === DEFAULT_WORKSPACE ? 'Red Cups' : 'Red Cups (Test)' });
      return seedDemoData();
    });
    console.log(seeded.skipped ? 'Workspace already has data – not seeded' : `Sample data loaded: ${JSON.stringify(seeded)}`);
  }
  await disconnectDb();
})().catch(async (err) => {
  console.error(err);
  await disconnectDb();
  process.exit(1);
});
