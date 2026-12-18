import compression from 'compression';
import cors from 'cors';
import express, { type RequestHandler } from 'express';
import * as helmetModule from 'helmet';
import morgan from 'morgan';
import { connectDb } from './config/db.js';
import { corsOrigins, env, envProblems } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { router } from './routes/index.js';
import { ApiError } from './utils/errors.js';
import { authService } from './services/authService.js';

// helmet ships separate ESM and CJS typings, and Vercel's builder type-checks against a
// variant where the default import isn't callable. Pick the function at runtime and type it
// as plain middleware, so this compiles in every module mode.
const helmetExport = helmetModule as unknown as { default?: unknown };
const helmet = (typeof helmetExport.default === 'function' ? helmetExport.default : helmetModule) as unknown as () => RequestHandler;

/** Serverless: connect (and bootstrap the admin) on the first request, then reuse the connection. */
let dbReady: Promise<unknown> | null = null;
const ensureDb: RequestHandler = (_req, _res, next) => {
  dbReady ??= connectDb()
    .then(() => authService.ensureAdmin())
    .catch((err) => {
      dbReady = null; // retry on the next request
      console.error('MongoDB connection failed:', err instanceof Error ? err.message : err);
      throw new ApiError(
        503,
        'DB_UNAVAILABLE',
        'Cannot connect to the database. Check MONGODB_URI and that Atlas → Network Access allows this server (0.0.0.0/0 for Vercel).',
      );
    });
  dbReady.then(() => next(), next);
};

export const createApp = ({ lazyDb = false } = {}) => {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || corsOrigins.includes(origin)),
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      maxAge: 600,
    }),
  );
  app.use(compression());
  app.use(express.json({ limit: '100kb' }));
  if (env.NODE_ENV !== 'test') app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'));
  // Friendly root, so opening the deployment URL doesn't look broken
  app.get('/', (_req, res) => res.json({ name: 'Red Cups API', health: '/api/health' }));
  if (envProblems.length) {
    // Readable from any origin (it carries no data), so the frontend can show the real problem
    // instead of a bare "CORS error"
    app.use((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE');
      if (req.method === 'OPTIONS') return void res.status(204).end();
      res.status(503).json({
        error: {
          code: 'CONFIG_ERROR',
          message: `Server configuration is incomplete. Set these environment variables: ${envProblems.join('; ')}`,
          // Names only (never values), to spot typos, the wrong project or a missing redeploy
          diagnostics: {
            vercelEnv: process.env.VERCEL_ENV ?? null,
            commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
            similarNamesFound: Object.keys(process.env).filter((k) => /mongo|jwt|secret/i.test(k)),
            hint: 'Add the variables to this project with "Production" ticked, then Redeploy. Existing deployments never pick up new variables.',
          },
        },
      });
    });
  }
  if (lazyDb) app.use('/api', ensureDb);

  app.use('/api', router);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
};

/** Entry point for Vercel (zero-config Express). `npm run dev/start` use server.ts instead. */
export default createApp({ lazyDb: true });
