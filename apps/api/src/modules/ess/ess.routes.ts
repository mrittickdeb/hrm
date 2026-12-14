import type { FastifyInstance } from 'fastify';
import {
  EssRequestCategory,
  EssRequestCreateSchema,
  EssRequestResolveSchema,
  EssRequestStatus,
  NotificationType,
  Role,
} from '@sukhochaya/shared';
import { requireRoles } from '../../plugins/auth.js';
import type { AuditStore } from '../audit/audit.store.js';
import type { EmployeeStore } from '../employees/employees.store.js';
import type { NotificationStore } from '../notifications/notifications.store.js';
import type { EssStore } from './ess.store.js';
import { badRequest, conflict, forbidden, notFound } from '../../utils/errors.js';

export function registerEssRoutes(
  app: FastifyInstance,
  deps: {
    essStore: EssStore;
    employeeStore: EmployeeStore;
    notificationStore: NotificationStore;
    auditStore: AuditStore;
    authenticate: (req: any, reply: any) => Promise<void>;
  },
) {
  const { essStore, employeeStore, notificationStore, auditStore, authenticate } = deps;

  app.get('/ess/requests', { preHandler: [authenticate] }, async (request, reply) => {
    const q = request.query as { status?: string };
    const isHr =
      request.authUser!.role === Role.HR_ADMIN || request.authUser!.role === Role.SUPER_ADMIN;
    const allowedEmployeeIds = isHr
      ? undefined
      : [request.authUser!.employeeId ?? ''];

    const [list, employees] = await Promise.all([
      essStore.list({ allowedEmployeeIds, status: q.status }),
      employeeStore.list({ allowedEmployeeIds }),
    ]);
    const empById = new Map(employees.map((e) => [e.id, e]));
    const enriched = list.map((item) => {
      const emp = empById.get(item.employeeId);
      return {
        ...item,
        employeeName: emp ? `${emp.firstName} ${emp.lastName}` : undefined,
        employeeCode: emp?.employeeCode,
      };
    });
    return reply.send({ success: true, data: enriched, requestId: request.requestId });
  });

  app.post('/ess/requests', { preHandler: [authenticate] }, async (request, reply) => {
    const employeeId = request.authUser!.employeeId;
    if (!employeeId) throw forbidden('User has no linked employee profile');

    const parsed = EssRequestCreateSchema.safeParse(request.body);
    if (!parsed.success) {
      throw badRequest('Invalid ESS request payload', { issues: parsed.error.flatten() });
    }

    const created = await essStore.createRequest({
      employeeId,
      category: parsed.data.category,
      subject: parsed.data.subject,
      payloadJson: parsed.data.payloadJson ?? null,
    });

    return reply.code(201).send({ success: true, data: created, requestId: request.requestId });
  });

  app.patch(
    '/ess/requests/:id/resolve',
    { preHandler: [authenticate, requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = EssRequestResolveSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid ESS resolution payload', { issues: parsed.error.flatten() });
      }

      const existing = await essStore.findById(id);
      if (!existing) throw notFound('ESS request not found');
      if (
        existing.employeeId === request.authUser!.employeeId &&
        request.authUser!.role === Role.HR_ADMIN
      ) {
        throw forbidden('HR Admin cannot resolve their own HR helpdesk request');
      }
      if (
        existing.status === EssRequestStatus.RESOLVED ||
        existing.status === EssRequestStatus.REJECTED
      ) {
        throw conflict('ESS request has already been closed');
      }

      const updated = await essStore.resolve(id, {
        status: parsed.data.status,
        resolvedById: request.authUser!.userId,
        resolutionNote: parsed.data.resolutionNote,
      });

      const emp = await employeeStore.findById(existing.employeeId);

      // Whitelisted safe self-service field application upon HR approval
      if (
        parsed.data.status === EssRequestStatus.RESOLVED &&
        parsed.data.applyProfileChanges &&
        existing.category === EssRequestCategory.PROFILE_UPDATE &&
        existing.payloadJson &&
        emp
      ) {
        const allowMobilePunch =
          typeof existing.payloadJson.allowMobilePunch === 'boolean'
            ? existing.payloadJson.allowMobilePunch
            : undefined;
        if (allowMobilePunch !== undefined) {
          await employeeStore.update(emp.id, { allowMobilePunch });
        }
      }

      if (emp) {
        await notificationStore.createNotification({
          userId: emp.userId,
          type: NotificationType.SYSTEM,
          title: `HR Request ${parsed.data.status}`,
          body: `${existing.subject}: ${parsed.data.resolutionNote}`,
          deepLink: `/modules/ess?id=${existing.id}`,
        });
      }

      await auditStore.record({
        actorUserId: request.authUser!.userId,
        action: 'ESS_REQUEST_RESOLVED',
        entityType: 'EssRequest',
        entityId: id,
        afterJson: updated,
        ipAddress: request.ip,
      });

      return reply.send({ success: true, data: updated, requestId: request.requestId });
    },
  );
}
