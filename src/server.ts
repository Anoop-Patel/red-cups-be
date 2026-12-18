import { connectDb, disconnectDb } from './config/db.js';
import { env } from './config/env.js';
import { createApp } from './app.js';
import { authService } from './services/authService.js';
import { settingsService } from './services/settingsService.js';

const start = async () => {
  await connectDb();
  if (await authService.ensureAdmin()) console.log(`Created admin account ${env.ADMIN_EMAIL}`);
  await settingsService.get();
  const server = createApp().listen(env.PORT, () => console.log(`Red Cups API listening on http://localhost:${env.PORT}/api`));

  const shutdown = (signal: string) => {
    console.log(`${signal} received, shutting down`);
    server.close(() => void disconnectDb().then(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
};

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
