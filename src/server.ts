/*
 * Long-running server (npm run dev / npm start).
 * On Vercel this file is never started as a server: it only re-exports the
 * serverless app, so whichever entry file Vercel picks, nothing calls listen() or exit().
 */
import app, { createApp } from './app.js';
import { connectDb, disconnectDb } from './config/db.js';
import { env, isServerless } from './config/env.js';
import { authService } from './services/authService.js';

const start = async () => {
  await connectDb();
  if (await authService.ensureAdmin()) console.log(`Created admin account ${env.ADMIN_EMAIL}`);
  const server = createApp().listen(env.PORT, () => console.log(`Red Cups API listening on http://localhost:${env.PORT}/api`));

  const shutdown = (signal: string) => {
    console.log(`${signal} received, shutting down`);
    server.close(() => void disconnectDb().then(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
};

if (!isServerless) {
  start().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}

export default app;
