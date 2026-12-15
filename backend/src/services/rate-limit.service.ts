import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import type Redis from 'ioredis';
import { RedisStore, type RedisReply } from 'rate-limit-redis';

function createRedisStore(client: Redis, prefix: string): RedisStore {
  return new RedisStore({
    prefix,
    sendCommand: (command: string, ...args: string[]) => client.call(command, ...args) as Promise<RedisReply>,
  });
}

function rateLimitHandler(code: string): RequestHandler {
  return (req, res) => {
    res.status(429).json({
      error: { code, message: 'Too many requests. Try again later.', requestId: req.requestId },
      requestId: req.requestId,
    });
  };
}

export function createRateLimiters(client: Redis): {
  api: RequestHandler;
  login: RequestHandler;
  refresh: RequestHandler;
} {
  const common = { standardHeaders: true as const, legacyHeaders: false, passOnStoreError: false };
  return {
    api: rateLimit({
      ...common,
      windowMs: 60_000,
      limit: 120,
      store: createRedisStore(client, 'smart-stock:api:'),
      handler: rateLimitHandler('RATE_LIMITED'),
    }),
    login: rateLimit({
      ...common,
      windowMs: 15 * 60_000,
      limit: 8,
      store: createRedisStore(client, 'smart-stock:auth:login:'),
      handler: rateLimitHandler('LOGIN_RATE_LIMITED'),
    }),
    refresh: rateLimit({
      ...common,
      windowMs: 15 * 60_000,
      limit: 30,
      store: createRedisStore(client, 'smart-stock:auth:refresh:'),
      handler: rateLimitHandler('REFRESH_RATE_LIMITED'),
    }),
  };
}
