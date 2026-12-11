import crypto from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import type { AuditEntryInput, AuditRecord, AuditStore } from '../../plugins/audit.js';

export type { AuditEntryInput, AuditRecord, AuditStore };

export class PrismaAuditStore implements AuditStore {
  constructor(private readonly prisma: PrismaClient) {}

  async record(entry: AuditEntryInput): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        actorUserId: entry.actorUserId,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        beforeJson: entry.beforeJson !== undefined ? (entry.beforeJson as object) : undefined,
        afterJson: entry.afterJson !== undefined ? (entry.afterJson as object) : undefined,
        ipAddress: entry.ipAddress,
        userAgent: entry.userAgent,
      },
    });
  }

  async list(filters: {
    entityType?: string;
    actorUserId?: string;
    limit: number;
    cursor?: string;
  }) {
    const rows = await this.prisma.auditLog.findMany({
      where: {
        entityType: filters.entityType,
        actorUserId: filters.actorUserId,
      },
      orderBy: { createdAt: 'desc' },
      take: filters.limit + 1,
      ...(filters.cursor ? { cursor: { id: filters.cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > filters.limit;
    const items = hasMore ? rows.slice(0, filters.limit) : rows;
    return {
      items,
      nextCursor: hasMore ? items[items.length - 1]!.id : null,
    };
  }
}

export class InMemoryAuditStore implements AuditStore {
  public readonly entries: AuditRecord[] = [];

  async record(entry: AuditEntryInput): Promise<void> {
    this.entries.unshift({
      ...entry,
      id: `aud_${crypto.randomBytes(6).toString('hex')}`,
      createdAt: new Date(),
    });
  }

  async list(filters: {
    entityType?: string;
    actorUserId?: string;
    limit: number;
    cursor?: string;
  }) {
    const filtered = this.entries.filter((e) => {
      if (filters.entityType && e.entityType !== filters.entityType) return false;
      if (filters.actorUserId && e.actorUserId !== filters.actorUserId) return false;
      return true;
    });
    const startIdx = filters.cursor
      ? Math.max(0, filtered.findIndex((e) => e.id === filters.cursor) + 1)
      : 0;
    const slice = filtered.slice(startIdx, startIdx + filters.limit);
    const hasMore = startIdx + filters.limit < filtered.length;
    return {
      items: slice,
      nextCursor: hasMore ? slice[slice.length - 1]!.id : null,
    };
  }
}
