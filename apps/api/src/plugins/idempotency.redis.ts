import type { Redis } from 'ioredis';
import type { IdempotencyStore } from './idempotency.js';

export class RedisIdempotencyStore implements IdempotencyStore {
  constructor(private readonly redis: Redis) {}

  async get(key: string) {
    const raw = await this.redis.get(`idem:${key}`);
    if (!raw) return null;
    return JSON.parse(raw) as { statusCode: number; bodyHash: string; responseJson: unknown };
  }

  async set(
    key: string,
    value: { statusCode: number; bodyHash: string; responseJson: unknown },
    ttlSeconds: number,
  ) {
    await this.redis.set(`idem:${key}`, JSON.stringify(value), 'EX', ttlSeconds);
  }
}
