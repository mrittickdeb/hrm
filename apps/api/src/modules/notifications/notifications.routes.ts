import type { FastifyInstance } from 'fastify';
import {
  AnnouncementCreateSchema,
  NotificationType,
  PushTokenRegisterSchema,
  Role,
} from '@sukhochaya/shared';
import { requireRoles } from '../../plugins/auth.js';
import type { AuditStore } from '../audit/audit.store.js';
import type { EmployeeStore } from '../employees/employees.store.js';
import type { NotificationStore } from './notifications.store.js';
import { badRequest, forbidden, notFound } from '../../utils/errors.js';

export function registerNotificationRoutes(
  app: FastifyInstance,
  deps: {
    notificationStore: NotificationStore;
    employeeStore: EmployeeStore;
    auditStore: AuditStore;
    authenticate: (req: any, reply: any) => Promise<void>;
  },
) {
  const { notificationStore, employeeStore, auditStore, authenticate } = deps;

  app.get('/notifications', { preHandler: [authenticate] }, async (request, reply) => {
    const data = await notificationStore.listForUser(request.authUser!.userId);
    return reply.send({ success: true, data, requestId: request.requestId });
  });

  app.patch('/notifications/:id/read', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const updated = await notificationStore.markRead(id, request.authUser!.userId);
    if (!updated) throw notFound('Notification not found');
    return reply.send({ success: true, data: updated, requestId: request.requestId });
  });

  app.post('/notifications/read-all', { preHandler: [authenticate] }, async (request, reply) => {
    const markedCount = await notificationStore.markAllRead(request.authUser!.userId);
    return reply.send({ success: true, data: { markedCount }, requestId: request.requestId });
  });

  app.post('/notifications/push-token', { preHandler: [authenticate] }, async (request, reply) => {
    const parsed = PushTokenRegisterSchema.safeParse(request.body);
    if (!parsed.success) {
      throw badRequest('Invalid push token payload', { issues: parsed.error.flatten() });
    }
    await notificationStore.upsertPushToken({
      userId: request.authUser!.userId,
      ...parsed.data,
    });
    return reply.send({ success: true, data: { registered: true }, requestId: request.requestId });
  });

  app.get('/announcements', { preHandler: [authenticate] }, async (request, reply) => {
    const employeeId = request.authUser!.employeeId;
    const emp = employeeId ? await employeeStore.findById(employeeId) : null;
    const list = await notificationStore.listActiveAnnouncements({
      departmentId: emp?.departmentId ?? null,
      employeeId,
    });
    return reply.send({ success: true, data: list, requestId: request.requestId });
  });

  app.post(
    '/announcements',
    { preHandler: [authenticate, requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const parsed = AnnouncementCreateSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid announcement payload', { issues: parsed.error.flatten() });
      }
      const created = await notificationStore.createAnnouncement({
        title: parsed.data.title,
        body: parsed.data.body,
        category: parsed.data.category,
        departmentId: parsed.data.departmentId ?? null,
        requireAck: parsed.data.requireAck,
        attachmentKey: parsed.data.attachmentKey ?? null,
        publishedById: request.authUser!.userId,
        expiresAt: parsed.data.expiresAtIso ? new Date(parsed.data.expiresAtIso) : null,
      });

      // Fan out notification to target employees
      const targets = await employeeStore.list({
        departmentId: created.departmentId ?? undefined,
      });
      await notificationStore.createNotificationsBatch(
        targets.map((emp) => ({
          userId: emp.userId,
          type: NotificationType.CIRCULAR,
          title: created.title,
          body: created.requireAck
            ? 'Action required: Please read and acknowledge this HR circular.'
            : created.body.slice(0, 140),
          deepLink: `/modules/inbox?announcement=${created.id}`,
        })),
      );

      await auditStore.record({
        actorUserId: request.authUser!.userId,
        action: 'ANNOUNCEMENT_PUBLISHED',
        entityType: 'Announcement',
        entityId: created.id,
        afterJson: { category: created.category, targetCount: targets.length },
        ipAddress: request.ip,
      });

      return reply.code(201).send({ success: true, data: created, requestId: request.requestId });
    },
  );

  app.post(
    '/announcements/:id/acknowledge',
    { preHandler: [authenticate] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const employeeId = request.authUser!.employeeId;
      if (!employeeId) throw forbidden('User has no linked employee profile');

      const active = await notificationStore.listActiveAnnouncements({ employeeId });
      if (!active.some((a) => a.id === id)) {
        throw notFound('Announcement not found or expired');
      }

      const ack = await notificationStore.acknowledgeAnnouncement(id, employeeId);
      return reply.send({ success: true, data: ack, requestId: request.requestId });
    },
  );
}
