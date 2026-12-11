import { createHash } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ErrorCode } from '@sukhochaya/shared';
import { conflict } from '../utils/errors.js';

export interface IdempotencyStore {
  get(key: string): Promise<{ statusCode: number; bodyHash: string; responseJson: unknown } | null>;
  set(
    key: string,
    value: { statusCode: number; bodyHash: string; responseJson: unknown },
    ttlSeconds: number,
  ): Promise<void>;
}

export class InMemoryIdempotencyStore implements IdempotencyStore {
  private readonly store = new Map<
    string,
    { statusCode: number; bodyHash: string; responseJson: unknown; expiresAt: number }
  >();

  async get(key: string) {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return {
      statusCode: entry.statusCode,
      bodyHash: entry.bodyHash,
      responseJson: entry.responseJson,
    };
  }

  async set(
    key: string,
    value: { statusCode: number; bodyHash: string; responseJson: unknown },
    ttlSeconds: number,
  ) {
    this.store.set(key, {
      ...value,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }
}

export function hashRequestPayload(body: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(body ?? {}))
    .digest('hex');
}

export function withIdempotency(store: IdempotencyStore, ttlSeconds = 86_400) {
  return async function idempotencyPreHandler(request: FastifyRequest, reply: FastifyReply) {
    const rawKey = request.headers['idempotency-key'];
    if (!rawKey || typeof rawKey !== 'string') return;

    const userPart = request.authUser?.userId ?? 'anon';
    const scopedKey = `${userPart}:${request.method}:${request.routeOptions.url}:${rawKey}`;
    const bodyHash = hashRequestPayload(request.body);
    const cached = await store.get(scopedKey);

    if (cached) {
      if (cached.bodyHash !== bodyHash) {
        throw conflict(
          'Idempotency-Key was already used with a different request payload',
          ErrorCode.IDEMPOTENCY_CONFLICT,
        );
      }
      return reply.code(cached.statusCode).send(cached.responseJson);
    }

    (request as FastifyRequest & { _idempotencyMeta?: { scopedKey: string; bodyHash: string; ttlSeconds: number } })._idempotencyMeta = {
      scopedKey,
      bodyHash,
      ttlSeconds,
    };
  };
}
