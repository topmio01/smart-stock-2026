import { resolve } from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: resolve(process.cwd(), '../.env') });

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';

async function start(): Promise<void> {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be a valid TCP port');
  }

  const [database, authModule, redisModule, rateLimitModule, appModule] = await Promise.all([
    import('./config/database.js'),
    import('./services/auth.service.js'),
    import('./services/redis.service.js'),
    import('./services/rate-limit.service.js'),
    import('./app.js'),
  ]);
  const sequelize = database.sequelize;
  const authService = new authModule.AuthService();
  authModule.assertAuthConfiguration();
  const redis = redisModule.createRedisClient();

  try {
    await Promise.all([sequelize.authenticate(), redis.connect().then(() => redis.ping())]);
    const app = appModule.createApp({
      authService,
      rateLimiters: rateLimitModule.createRateLimiters(redis),
      readinessCheck: async () => {
        await Promise.all([sequelize.authenticate(), redis.ping()]);
      },
    });
    const server = app.listen(port, host, () => {
      console.info(`SMART STOCK API listening on ${host}:${port}`);
    });

    let closing = false;
    const shutdown = (signal: string) => {
      if (closing) return;
      closing = true;
      console.info(`SMART STOCK API shutting down (${signal})`);
      server.close(() => {
        void Promise.allSettled([sequelize.close(), redis.quit()]);
      });
    };
    process.once('SIGINT', () => shutdown('SIGINT'));
    process.once('SIGTERM', () => shutdown('SIGTERM'));
  } catch (error) {
    redis.disconnect();
    await sequelize.close().catch(() => undefined);
    throw error;
  }
}

start().catch((error: unknown) => {
  console.error('SMART STOCK API failed to start');
  if (process.env.NODE_ENV !== 'production') console.error(error);
  process.exitCode = 1;
});
