import type { FastifyInstance } from 'fastify';
import {
  ApprovalStatus,
  ReviewDecisionSchema,
  Role,
  ShiftRosterAssignSchema,
  ShiftSwapCreateSchema,
  ShiftTemplateCreateSchema,
  addCalendarDays,
  toIstDateString,
} from '@sukhochaya/shared';
import { assertCanAccessEmployee, requireRoles } from '../../plugins/auth.js';
import type { AuditStore } from '../audit/audit.store.js';
import { generateRosterPlan } from './shift.engine.js';
import type { ShiftStore } from './shift.store.js';
import { badRequest, conflict, forbidden, notFound } from '../../utils/errors.js';

export function registerShiftRoutes(
  app: FastifyInstance,
  deps: {
    shiftStore: ShiftStore;
    auditStore: AuditStore;
    authenticate: (req: any, reply: any) => Promise<void>;
  },
) {
  const { shiftStore, auditStore, authenticate } = deps;

  app.get('/shifts/templates', { preHandler: [authenticate] }, async (request, reply) => {
    const templates = await shiftStore.listTemplates();
    return reply.send({ success: true, data: templates, requestId: request.requestId });
  });

  app.post(
    '/shifts/templates',
    { preHandler: [authenticate, requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const parsed = ShiftTemplateCreateSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid shift template payload', { issues: parsed.error.flatten() });
      }
      const isCrossMidnight = parsed.data.endTime <= parsed.data.startTime;
      const created = await shiftStore.createTemplate({
        ...parsed.data,
        isCrossMidnight,
      });
      return reply.code(201).send({ success: true, data: created, requestId: request.requestId });
    },
  );

  app.get('/shifts/roster', { preHandler: [authenticate] }, async (request, reply) => {
    const q = request.query as { startDate?: string; endDate?: string };
    const startDate = q.startDate ?? toIstDateString(new Date());
    const endDate = q.endDate ?? addCalendarDays(startDate, 6);

    const scope = request.accessScope!;
    const allowedEmployeeIds =
      scope.level === 'SELF'
        ? [scope.employeeId]
        : scope.level === 'TEAM'
          ? scope.employeeIds
          : undefined;

    const rows = await shiftStore.listRoster({ allowedEmployeeIds, startDate, endDate });
    return reply.send({ success: true, data: rows, requestId: request.requestId });
  });

  app.post(
    '/shifts/roster/assign',
    { preHandler: [authenticate, requireRoles(Role.MANAGER, Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const parsed = ShiftRosterAssignSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid roster assignment payload', { issues: parsed.error.flatten() });
      }
      for (const empId of parsed.data.employeeIds) {
        assertCanAccessEmployee(request.accessScope, empId);
      }

      const plan = generateRosterPlan(parsed.data);
      const count = await shiftStore.upsertRosterBatch(
        plan.map((item) => ({
          ...item,
          assignedById: request.authUser!.userId,
        })),
      );

      await auditStore.record({
        actorUserId: request.authUser!.userId,
        action: 'SHIFT_ROSTER_ASSIGNED',
        entityType: 'ShiftRoster',
        entityId: `${parsed.data.startDate}_${parsed.data.endDate}`,
        afterJson: { count, mode: parsed.data.mode, employees: parsed.data.employeeIds.length },
        ipAddress: request.ip,
      });

      return reply.code(201).send({
        success: true,
        data: { assignedSlots: count, sample: plan.slice(0, 7) },
        requestId: request.requestId,
      });
    },
  );

  app.post('/shifts/swaps', { preHandler: [authenticate] }, async (request, reply) => {
    const requesterId = request.authUser!.employeeId;
    if (!requesterId) throw forbidden('User has no linked employee profile');

    const parsed = ShiftSwapCreateSchema.safeParse(request.body);
    if (!parsed.success) {
      throw badRequest('Invalid shift swap payload', { issues: parsed.error.flatten() });
    }
    if (parsed.data.targetEmployeeId === requesterId) {
      throw badRequest('Cannot swap a shift with yourself');
    }

    const created = await shiftStore.createSwapRequest({
      requesterId,
      targetEmployeeId: parsed.data.targetEmployeeId,
      rosterDate: parsed.data.rosterDate,
      reason: parsed.data.reason,
    });
    return reply.code(201).send({ success: true, data: created, requestId: request.requestId });
  });

  app.get('/shifts/swaps', { preHandler: [authenticate] }, async (request, reply) => {
    const scope = request.accessScope!;
    const allowedEmployeeIds =
      scope.level === 'SELF'
        ? [scope.employeeId]
        : scope.level === 'TEAM'
          ? scope.employeeIds
          : undefined;
    const swaps = await shiftStore.listSwapRequests(allowedEmployeeIds);
    return reply.send({ success: true, data: swaps, requestId: request.requestId });
  });

  app.patch(
    '/shifts/swaps/:id/review',
    { preHandler: [authenticate, requireRoles(Role.MANAGER, Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = ReviewDecisionSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid swap review payload', { issues: parsed.error.flatten() });
      }
      const existing = await shiftStore.findSwapById(id);
      if (!existing) throw notFound('Shift swap request not found');
      assertCanAccessEmployee(request.accessScope, existing.requesterId);

      if (
        existing.requesterId === request.authUser!.employeeId &&
        (request.authUser!.role === Role.MANAGER || request.authUser!.role === Role.HR_ADMIN)
      ) {
        throw forbidden('You cannot review your own shift swap request');
      }

      if (existing.status !== ApprovalStatus.PENDING) {
        throw conflict('Shift swap request already reviewed');
      }

      const updated = await shiftStore.reviewSwapAtomic({
        swapId: id,
        decision: parsed.data.decision,
        reviewerId: request.authUser!.userId,
      });

      return reply.send({ success: true, data: updated, requestId: request.requestId });
    },
  );
}
