import compression from 'compression';
import cors from 'cors';
import express, { type RequestHandler } from 'express';
import * as helmetModule from 'helmet';
import morgan from 'morgan';
import { connectDb } from './config/db.js';
import { corsOrigins, env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { router } from './routes/index.js';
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
      throw err;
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
  if (lazyDb) app.use('/api', ensureDb);

  app.use('/api', router);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
};

/** Entry point for Vercel (zero-config Express). `npm run dev/start` use server.ts instead. */
export default createApp({ lazyDb: true });
