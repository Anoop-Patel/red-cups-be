# Red Cups API

Backend for the Red Cups event & guest management app: events, guests, installment payments, receipts, attendance and public QR verification.

**Stack:** Node 20+, Express 4, MongoDB (Mongoose 8), zod, JWT, Vitest + Supertest.

## Run it

```bash
npm install
cp .env.example .env          # then fill in MONGODB_URI and JWT_SECRET
npm run seed                  # admin account + demo data (skips if data exists)
npm run dev                   # http://localhost:4000/api
```

Then start the frontend (`red-cups`) with `VITE_API_BASE_URL=http://localhost:4000/api` in `.env.local`.

| Script | What it does |
| --- | --- |
| `npm run dev` | Watch mode with tsx |
| `npm run build` / `npm start` | Compile to `dist/` and run it |
| `npm run seed` | Create the admin from `ADMIN_*` env and load demo data into the `main` workspace. `-- --reset` replaces it; `-- --workspace test --reset` reloads the test workspace |
| `npm run admin:set` | Create/update the `ADMIN_*` admin (also resets a forgotten password). With `--email --mobile --name --workspace --password-env VAR [--seed]` it manages any other admin |
| `npm test` | Full test suite against `MONGODB_TEST_DB_NAME` (the test database is dropped before and after) |
| `npm run typecheck` | TypeScript only |

### Environment

| Variable | Notes |
| --- | --- |
| `MONGODB_URI` | Atlas connection string. Transactions need a replica set (Atlas has one) |
| `MONGODB_DB_NAME` | App database, default `redcups` |
| `MONGODB_TEST_DB_NAME` | Test database, default `redcups_test`; must differ from the app database |
| `JWT_SECRET` | At least 16 characters, random |
| `JWT_EXPIRES_IN` | Default `12h` |
| `CORS_ORIGIN` | Comma-separated frontend origins |
| `ADMIN_EMAIL` / `ADMIN_MOBILE` / `ADMIN_PASSWORD` / `ADMIN_NAME` | Main admin. Created when no admin exists; `npm run admin:set` applies changes later |

## API

All routes are under `/api`. Everything except `health`, `auth/login` and `verify/:token` needs `Authorization: Bearer <token>`.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/health` | `{ status, db }` |
| POST | `/auth/login` | `{ identifier, password }` where `identifier` is an email or mobile (`+91 98…`, `098…` work) → `{ token, admin }`; rate limited |
| POST | `/auth/change-password` | `{ currentPassword, newPassword, confirmPassword }` → fresh `{ token, admin }`; every older session is signed out |
| GET | `/auth/me` | Current admin |
| GET/POST | `/events` | |
| GET/PUT/DELETE | `/events/:id` | Delete returns 409 while guests are registered |
| GET/POST | `/guests` | POST may include `initialPayment` + `initialPaymentMethod`; returns `{ guest, receipt }` |
| GET/PUT/DELETE | `/guests/:id` | Delete cascades to payments and receipts |
| POST/DELETE | `/guests/:id/check-in` | Check in / undo; 409 if already in / not in |
| GET | `/guests/:id/payments` | |
| GET/POST | `/guests/:id/receipts` | POST issues a new receipt snapshot |
| POST | `/guests/:id/receipts/current` | Latest receipt if still accurate (200), otherwise a new one (201) |
| GET/POST | `/payments` | GET supports `limit`, `offset`; POST returns `{ payment, guest, receipt }` |
| PUT/DELETE | `/payments/:id` | Balance is recalculated; a payment can't move to another guest |
| GET | `/receipts`, `/receipts/:id` | |
| GET/PATCH | `/settings` | Organisation name, contact details, default country code, receipt footer |
| GET | `/verify/:token` | **Public.** Name, guest ID, masked mobile, payment status, amounts, attendance, event, latest receipt number |

Errors always look like `{ "error": { "code", "message", "fields"? } }`. `fields` maps form field names to messages, the same wording the frontend uses.

## Workspaces (real vs test data)

Each admin belongs to a **workspace**. `main` holds the real data; a test admin in workspace `test` has its own events, guests, payments, receipts, settings and numbering, and can't see or change anything in `main` (the API returns 404). The workspace comes from the signed-in admin and is applied to every query automatically. A query that runs without one throws rather than reading across workspaces. Public QR verification works for both.

Create a test admin with sample data:

```bash
TEST_ADMIN_PASSWORD='…' npm run admin:set -- --email test@example.com --mobile 9xxxxxxxxx \
  --name "Test Admin" --workspace test --password-env TEST_ADMIN_PASSWORD --seed
```

Data created before workspaces existed is moved into `main` automatically on startup.

## Deploying to Vercel

`src/app.ts` default-exports the app, so Vercel's zero-config Express support uses it. It connects to MongoDB on the first request and reuses the connection after that.

1. In the Vercel project, set **all** variables from `.env.example` (`MONGODB_URI`, `JWT_SECRET`, `CORS_ORIGIN` = your deployed frontend URL, `PUBLIC_APP_URL`, `NODE_ENV=production`, …).
2. In MongoDB Atlas → Network Access, allow Vercel to connect (Vercel has no fixed IPs, so this usually means `0.0.0.0/0` with a strong password).
3. Point the frontend's `VITE_API_BASE_URL` at `https://<your-api>.vercel.app/api`.

## Business rules and how they're enforced

- **Money is stored as integer paise** and returned as rupees, so `0.1 + 0.2` adds up to exactly `0.3`. Amounts allow at most 2 decimals.
- **Payments never exceed the fee.** Each payment write runs in a MongoDB transaction that first locks the guest document. Concurrent payments for the same guest are serialised, so two simultaneous ₹1,000 payments against a ₹1,500 balance can't both succeed.
- **Paid / pending / status are derived** from the payment history inside the same transaction, never typed in.
- **One registration per mobile per event**, enforced by a unique index (`eventId + countryCode + mobile`). This holds even for simultaneous submissions, and a failed registration leaves no orphan payments or receipts.
- **Check-in is atomic** (`checkedInAt: null` → timestamp in one conditional update).
- **Receipts are immutable snapshots.** Guest codes, transaction IDs and receipt numbers come from atomic counters.
- **QR tokens are random** (96 bits) and contain no personal data. The verify endpoint masks the phone number and exposes no internal IDs.
- Registration and payment dates can't be in the future. Closed events don't accept new registrations, and a guest's fee can't drop below what they have already paid.

## Tests

`npm test` runs 115 tests across auth (email and mobile login, password change), workspaces, events, guests, payments, receipts, verification, settings and attendance. They include the edge cases: invalid/expired/forged tokens, malformed JSON and ids, every validation message, duplicate and concurrent registrations, concurrent overpayment, floating-point sums, editing and deleting payments, cascade deletes, receipt reuse and regeneration, and simultaneous check-ins.
