import crypto from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import type { AnnouncementCategory, NotificationType } from '@sukhochaya/shared';

export interface NotificationRecord {
  id: string;
  userId: string;
  type: NotificationType | string;
  title: string;
  body: string;
  deepLink: string | null;
  isRead: boolean;
  createdAt: Date;
}

export interface AnnouncementRecord {
  id: string;
  title: string;
  body: string;
  category: AnnouncementCategory | string;
  departmentId: string | null;
  requireAck: boolean;
  attachmentKey: string | null;
  publishedById: string;
  publishedAt: Date;
  expiresAt: Date | null;
}

export interface NotificationStore {
  createNotification(input: {
    userId: string;
    type: NotificationType | string;
    title: string;
    body: string;
    deepLink?: string | null;
  }): Promise<NotificationRecord>;
  createNotificationsBatch(
    items: Array<{
      userId: string;
      type: NotificationType | string;
      title: string;
      body: string;
      deepLink?: string | null;
    }>,
  ): Promise<number>;
  listForUser(userId: string, limit?: number): Promise<{ items: NotificationRecord[]; unreadCount: number }>;
  markRead(id: string, userId: string): Promise<NotificationRecord | null>;
  markAllRead(userId: string): Promise<number>;
  upsertPushToken(input: {
    userId: string;
    expoToken: string;
    platform: string;
    deviceId: string;
  }): Promise<void>;
  createAnnouncement(input: {
    title: string;
    body: string;
    category: AnnouncementCategory | string;
    departmentId: string | null;
    requireAck: boolean;
    attachmentKey: string | null;
    publishedById: string;
    expiresAt: Date | null;
  }): Promise<AnnouncementRecord>;
  listActiveAnnouncements(params: {
    departmentId?: string | null;
    employeeId?: string | null;
    now?: Date;
  }): Promise<Array<AnnouncementRecord & { hasAcknowledged: boolean; ackCount: number }>>;
  acknowledgeAnnouncement(announcementId: string, employeeId: string): Promise<{ acknowledgedAt: Date }>;
}

export class PrismaNotificationStore implements NotificationStore {
  constructor(private readonly prisma: PrismaClient) {}

  async createNotification(input: {
    userId: string;
    type: string;
    title: string;
    body: string;
    deepLink?: string | null;
  }): Promise<NotificationRecord> {
    return this.prisma.notification.create({
      data: {
        userId: input.userId,
        type: input.type,
        title: input.title,
        body: input.body,
        deepLink: input.deepLink ?? null,
      },
    });
  }

  async createNotificationsBatch(
    items: Array<{
      userId: string;
      type: string;
      title: string;
      body: string;
      deepLink?: string | null;
    }>,
  ): Promise<number> {
    if (items.length === 0) return 0;
    const res = await this.prisma.notification.createMany({
      data: items.map((i) => ({
        userId: i.userId,
        type: i.type,
        title: i.title,
        body: i.body,
        deepLink: i.deepLink ?? null,
      })),
    });
    return res.count;
  }

  async listForUser(userId: string, limit = 50) {
    const [items, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: limit,
      }),
      this.prisma.notification.count({ where: { userId, isRead: false } }),
    ]);
    return { items, unreadCount };
  }

  async markRead(id: string, userId: string): Promise<NotificationRecord | null> {
    const existing = await this.prisma.notification.findFirst({ where: { id, userId } });
    if (!existing) return null;
    return this.prisma.notification.update({
      where: { id },
      data: { isRead: true },
    });
  }

  async markAllRead(userId: string): Promise<number> {
    const res = await this.prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true },
    });
    return res.count;
  }

  async upsertPushToken(input: {
    userId: string;
    expoToken: string;
    platform: string;
    deviceId: string;
  }): Promise<void> {
    await this.prisma.devicePushToken.upsert({
      where: { expoToken: input.expoToken },
      create: input,
      update: { userId: input.userId, platform: input.platform, deviceId: input.deviceId },
    });
  }

  async createAnnouncement(input: {
    title: string;
    body: string;
    category: string;
    departmentId: string | null;
    requireAck: boolean;
    attachmentKey: string | null;
    publishedById: string;
    expiresAt: Date | null;
  }): Promise<AnnouncementRecord> {
    return this.prisma.announcement.create({ data: input });
  }

  async listActiveAnnouncements(params: {
    departmentId?: string | null;
    employeeId?: string | null;
    now?: Date;
  }) {
    const now = params.now ?? new Date();
    const rows = await this.prisma.announcement.findMany({
      where: {
        AND: [
          { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
          params.departmentId
            ? { OR: [{ departmentId: null }, { departmentId: params.departmentId }] }
            : {},
        ],
      },
      include: {
        acknowledgements: true,
      },
      orderBy: { publishedAt: 'desc' },
    });

    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      body: r.body,
      category: r.category,
      departmentId: r.departmentId,
      requireAck: r.requireAck,
      attachmentKey: r.attachmentKey,
      publishedById: r.publishedById,
      publishedAt: r.publishedAt,
      expiresAt: r.expiresAt,
      ackCount: r.acknowledgements.length,
      hasAcknowledged: Boolean(
        params.employeeId && r.acknowledgements.some((a) => a.employeeId === params.employeeId),
      ),
    }));
  }

  async acknowledgeAnnouncement(announcementId: string, employeeId: string) {
    const ack = await this.prisma.announcementAck.upsert({
      where: { announcementId_employeeId: { announcementId, employeeId } },
      create: { announcementId, employeeId },
      update: {},
    });
    return { acknowledgedAt: ack.acknowledgedAt };
  }
}

export class InMemoryNotificationStore implements NotificationStore {
  public readonly notifications: NotificationRecord[] = [];
  public readonly pushTokens = new Map<string, { userId: string; expoToken: string; platform: string; deviceId: string }>();
  public readonly announcements: AnnouncementRecord[] = [];
  public readonly acks = new Map<string, Date>(); // `${announcementId}:${employeeId}`

  async createNotification(input: {
    userId: string;
    type: string;
    title: string;
    body: string;
    deepLink?: string | null;
  }): Promise<NotificationRecord> {
    const rec: NotificationRecord = {
      id: `ntf_${crypto.randomBytes(6).toString('hex')}`,
      userId: input.userId,
      type: input.type,
      title: input.title,
      body: input.body,
      deepLink: input.deepLink ?? null,
      isRead: false,
      createdAt: new Date(),
    };
    this.notifications.unshift(rec);
    return { ...rec };
  }

  async createNotificationsBatch(
    items: Array<{ userId: string; type: string; title: string; body: string; deepLink?: string | null }>,
  ): Promise<number> {
    for (const item of items) {
      await this.createNotification(item);
    }
    return items.length;
  }

  async listForUser(userId: string, limit = 50) {
    const mine = this.notifications.filter((n) => n.userId === userId);
    return {
      items: mine.slice(0, limit).map((n) => ({ ...n })),
      unreadCount: mine.filter((n) => !n.isRead).length,
    };
  }

  async markRead(id: string, userId: string): Promise<NotificationRecord | null> {
    const found = this.notifications.find((n) => n.id === id && n.userId === userId);
    if (!found) return null;
    found.isRead = true;
    return { ...found };
  }

  async markAllRead(userId: string): Promise<number> {
    let count = 0;
    for (const n of this.notifications) {
      if (n.userId === userId && !n.isRead) {
        n.isRead = true;
        count += 1;
      }
    }
    return count;
  }

  async upsertPushToken(input: {
    userId: string;
    expoToken: string;
    platform: string;
    deviceId: string;
  }): Promise<void> {
    this.pushTokens.set(input.expoToken, input);
  }

  async createAnnouncement(input: {
    title: string;
    body: string;
    category: string;
    departmentId: string | null;
    requireAck: boolean;
    attachmentKey: string | null;
    publishedById: string;
    expiresAt: Date | null;
  }): Promise<AnnouncementRecord> {
    const rec: AnnouncementRecord = {
      ...input,
      id: `ann_${crypto.randomBytes(6).toString('hex')}`,
      publishedAt: new Date(),
    };
    this.announcements.unshift(rec);
    return { ...rec };
  }

  async listActiveAnnouncements(params: {
    departmentId?: string | null;
    employeeId?: string | null;
    now?: Date;
  }) {
    const now = params.now ?? new Date();
    return this.announcements
      .filter((a) => {
        if (a.expiresAt && a.expiresAt <= now) return false;
        if (params.departmentId && a.departmentId !== null && a.departmentId !== params.departmentId) {
          return false;
        }
        return true;
      })
      .map((a) => {
        const prefix = `${a.id}:`;
        let ackCount = 0;
        for (const key of this.acks.keys()) {
          if (key.startsWith(prefix)) ackCount += 1;
        }
        const hasAcknowledged = Boolean(params.employeeId && this.acks.has(`${a.id}:${params.employeeId}`));
        return { ...a, ackCount, hasAcknowledged };
      });
  }

  async acknowledgeAnnouncement(announcementId: string, employeeId: string) {
    const key = `${announcementId}:${employeeId}`;
    const existing = this.acks.get(key);
    if (existing) return { acknowledgedAt: existing };
    const now = new Date();
    this.acks.set(key, now);
    return { acknowledgedAt: now };
  }
}
