import type { FastifyInstance } from 'fastify';
import {
  KpiAssignBatchSchema,
  KpiSelfUpdateSchema,
  KpiTemplateCreateSchema,
  PerformanceEvaluationCreateSchema,
  RecognitionCreateSchema,
  Role,
} from '@sukhochaya/shared';
import { assertCanAccessEmployee, requireRoles } from '../../plugins/auth.js';
import type { AuditStore } from '../audit/audit.store.js';
import type { PerformanceStore } from './performance.store.js';
import { badRequest, forbidden, notFound } from '../../utils/errors.js';

export function registerPerformanceRoutes(
  app: FastifyInstance,
  deps: {
    performanceStore: PerformanceStore;
    auditStore: AuditStore;
    authenticate: (req: any, reply: any) => Promise<void>;
  },
) {
  const { performanceStore, auditStore, authenticate } = deps;

  app.get(
    '/performance/kpi-templates',
    { preHandler: [authenticate, requireRoles(Role.MANAGER, Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const list = await performanceStore.listTemplates();
      return reply.send({ success: true, data: list, requestId: request.requestId });
    },
  );

  app.post(
    '/performance/kpi-templates',
    { preHandler: [authenticate, requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const parsed = KpiTemplateCreateSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid KPI template payload', { issues: parsed.error.flatten() });
      }
      const created = await performanceStore.createTemplate({
        ...parsed.data,
        departmentId: parsed.data.departmentId ?? null,
      });
      return reply.code(201).send({ success: true, data: created, requestId: request.requestId });
    },
  );

  app.post(
    '/performance/kpis/assign',
    { preHandler: [authenticate, requireRoles(Role.MANAGER, Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const parsed = KpiAssignBatchSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid KPI assignment payload', { issues: parsed.error.flatten() });
      }
      assertCanAccessEmployee(request.accessScope, parsed.data.employeeId);
      if (
        parsed.data.employeeId === request.authUser!.employeeId &&
        (request.authUser!.role === Role.MANAGER || request.authUser!.role === Role.HR_ADMIN)
      ) {
        throw forbidden('You cannot assign KPIs to yourself');
      }
      const created = await performanceStore.replaceMonthlyKpis({
        employeeId: parsed.data.employeeId,
        cycleYear: parsed.data.cycleYear,
        cycleMonth: parsed.data.cycleMonth,
        kpis: parsed.data.kpis,
      });
      return reply.code(201).send({ success: true, data: created, requestId: request.requestId });
    },
  );

  app.get('/performance/kpis', { preHandler: [authenticate] }, async (request, reply) => {
    const q = request.query as { employeeId?: string; year?: string; month?: string };
    const now = new Date();
    const cycleYear = q.year ? Number(q.year) : now.getUTCFullYear();
    const cycleMonth = q.month ? Number(q.month) : now.getUTCMonth() + 1;

    if (q.employeeId) {
      assertCanAccessEmployee(request.accessScope, q.employeeId);
    }
    const scope = request.accessScope!;
    const allowedEmployeeIds =
      scope.level === 'SELF'
        ? [scope.employeeId]
        : scope.level === 'TEAM'
          ? scope.employeeIds
          : undefined;

    const list = await performanceStore.listKpis({
      allowedEmployeeIds,
      employeeId: q.employeeId,
      cycleYear,
      cycleMonth,
    });
    return reply.send({ success: true, data: list, requestId: request.requestId });
  });

  app.patch('/performance/kpis/:id/self-update', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = KpiSelfUpdateSchema.safeParse(request.body);
    if (!parsed.success) {
      throw badRequest('Invalid KPI self-update payload', { issues: parsed.error.flatten() });
    }
    const kpi = await performanceStore.findKpiById(id);
    if (!kpi) throw notFound('KPI assignment not found');
    if (kpi.employeeId !== request.authUser!.employeeId) {
      throw forbidden('Only the assigned employee can self-update their KPI score');
    }

    const updated = await performanceStore.updateKpiSelfScore(
      id,
      parsed.data.achievedValue,
      parsed.data.selfScore,
    );
    return reply.send({ success: true, data: updated, requestId: request.requestId });
  });

  app.post(
    '/performance/evaluations',
    { preHandler: [authenticate, requireRoles(Role.MANAGER, Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const parsed = PerformanceEvaluationCreateSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid performance evaluation payload', { issues: parsed.error.flatten() });
      }
      assertCanAccessEmployee(request.accessScope, parsed.data.employeeId);
      if (parsed.data.employeeId === request.authUser!.employeeId) {
        throw forbidden('Cannot evaluate your own performance');
      }

      const saved = await performanceStore.upsertEvaluation({
        ...parsed.data,
        evaluatorId: request.authUser!.userId,
      });

      await auditStore.record({
        actorUserId: request.authUser!.userId,
        action: 'PERFORMANCE_EVALUATION_SUBMITTED',
        entityType: 'PerformanceEvaluation',
        entityId: saved.id,
        afterJson: { employeeId: saved.employeeId, overallRating: saved.overallRating },
        ipAddress: request.ip,
      });

      return reply.code(201).send({ success: true, data: saved, requestId: request.requestId });
    },
  );

  app.get('/performance/evaluations', { preHandler: [authenticate] }, async (request, reply) => {
    const q = request.query as { employeeId?: string };
    if (q.employeeId) assertCanAccessEmployee(request.accessScope, q.employeeId);
    const scope = request.accessScope!;
    const allowedEmployeeIds =
      scope.level === 'SELF'
        ? [scope.employeeId]
        : scope.level === 'TEAM'
          ? scope.employeeIds
          : undefined;

    const list = await performanceStore.listEvaluations({
      allowedEmployeeIds,
      employeeId: q.employeeId,
    });
    return reply.send({ success: true, data: list, requestId: request.requestId });
  });

  app.post(
    '/performance/evaluations/:id/acknowledge',
    { preHandler: [authenticate] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const ev = await performanceStore.findEvaluationById(id);
      if (!ev) throw notFound('Performance evaluation not found');
      if (ev.employeeId !== request.authUser!.employeeId) {
        throw forbidden('Only the evaluated employee can acknowledge this review');
      }
      const updated = await performanceStore.acknowledgeEvaluation(id);
      return reply.send({ success: true, data: updated, requestId: request.requestId });
    },
  );

  app.post(
    '/performance/recognitions',
    { preHandler: [authenticate, requireRoles(Role.MANAGER, Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const parsed = RecognitionCreateSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid recognition payload', { issues: parsed.error.flatten() });
      }
      assertCanAccessEmployee(request.accessScope, parsed.data.employeeId);
      if (
        parsed.data.employeeId === request.authUser!.employeeId &&
        (request.authUser!.role === Role.MANAGER || request.authUser!.role === Role.HR_ADMIN)
      ) {
        throw forbidden('You cannot award recognition badges to yourself');
      }
      const created = await performanceStore.createRecognition({
        ...parsed.data,
        awardedById: request.authUser!.userId,
      });
      return reply.code(201).send({ success: true, data: created, requestId: request.requestId });
    },
  );

  app.get('/performance/recognitions', { preHandler: [authenticate] }, async (request, reply) => {
    const list = await performanceStore.listRecognitions();
    return reply.send({ success: true, data: list, requestId: request.requestId });
  });
}
