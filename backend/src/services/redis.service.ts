import Redis from 'ioredis';

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be configured`);
  return value;
}

export function createRedisClient(): Redis {
  const port = Number(process.env.REDIS_PORT ?? 6379);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('REDIS_PORT must be an integer between 1 and 65535');
  }
  return new Redis({
    host: requiredEnv('REDIS_HOST'),
    port,
    password: requiredEnv('REDIS_PASSWORD'),
    lazyConnect: true,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    retryStrategy: (attempt) => (attempt < 3 ? 200 : null),
  });
}
