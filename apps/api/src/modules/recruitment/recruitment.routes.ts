import type { FastifyInstance } from 'fastify';
import {
  CandidateCreateSchema,
  CandidateOnboardSchema,
  CandidateStage,
  CandidateStageUpdateSchema,
  JobPostingCreateSchema,
  Role,
} from '@sukhochaya/shared';
import { z } from 'zod';
import { requireRoles } from '../../plugins/auth.js';
import type { AuditStore } from '../audit/audit.store.js';
import type { RecruitmentStore } from './recruitment.store.js';
import { badRequest, conflict, notFound } from '../../utils/errors.js';

const JobStatusSchema = z.object({
  status: z.enum(['OPEN', 'PAUSED', 'CLOSED']),
});

export function registerRecruitmentRoutes(
  app: FastifyInstance,
  deps: {
    recruitmentStore: RecruitmentStore;
    auditStore: AuditStore;
    authenticate: (req: any, reply: any) => Promise<void>;
  },
) {
  const { recruitmentStore, auditStore, authenticate } = deps;

  app.get(
    '/recruitment/jobs',
    { preHandler: [authenticate, requireRoles(Role.MANAGER, Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const q = request.query as { status?: string };
      const list = await recruitmentStore.listJobs(q.status);
      return reply.send({ success: true, data: list, requestId: request.requestId });
    },
  );

  app.post(
    '/recruitment/jobs',
    { preHandler: [authenticate, requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const parsed = JobPostingCreateSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid job posting payload', { issues: parsed.error.flatten() });
      }
      const created = await recruitmentStore.createJob({
        ...parsed.data,
        salaryMinPaise: parsed.data.salaryMinPaise ?? null,
        salaryMaxPaise: parsed.data.salaryMaxPaise ?? null,
        createdById: request.authUser!.userId,
      });
      return reply.code(201).send({ success: true, data: created, requestId: request.requestId });
    },
  );

  app.patch(
    '/recruitment/jobs/:id/status',
    { preHandler: [authenticate, requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = JobStatusSchema.safeParse(request.body);
      if (!parsed.success) throw badRequest('Invalid job status');
      const existing = await recruitmentStore.findJobById(id);
      if (!existing) throw notFound('Job posting not found');
      const updated = await recruitmentStore.updateJobStatus(id, parsed.data.status);
      return reply.send({ success: true, data: updated, requestId: request.requestId });
    },
  );

  app.get(
    '/recruitment/candidates',
    { preHandler: [authenticate, requireRoles(Role.MANAGER, Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const q = request.query as { jobPostingId?: string; stage?: CandidateStage };
      const list = await recruitmentStore.listCandidates({
        jobPostingId: q.jobPostingId,
        stage: q.stage,
      });
      return reply.send({ success: true, data: list, requestId: request.requestId });
    },
  );

  app.post(
    '/recruitment/candidates',
    { preHandler: [authenticate, requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const parsed = CandidateCreateSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid candidate payload', { issues: parsed.error.flatten() });
      }
      const job = await recruitmentStore.findJobById(parsed.data.jobPostingId);
      if (!job) throw notFound('Job posting not found');
      if (job.status !== 'OPEN') throw conflict('Job posting is not open for new candidates');

      const created = await recruitmentStore.createCandidate({
        jobPostingId: parsed.data.jobPostingId,
        fullName: parsed.data.fullName,
        phone: parsed.data.phone,
        email: parsed.data.email ?? null,
        resumeStorageKey: parsed.data.resumeStorageKey,
        experienceYears: parsed.data.experienceYears ?? null,
        expectedSalaryPaise: parsed.data.expectedSalaryPaise ?? null,
      });
      return reply.code(201).send({ success: true, data: created, requestId: request.requestId });
    },
  );

  app.patch(
    '/recruitment/candidates/:id/stage',
    { preHandler: [authenticate, requireRoles(Role.MANAGER, Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = CandidateStageUpdateSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid candidate stage payload', { issues: parsed.error.flatten() });
      }

      const cand = await recruitmentStore.findCandidateById(id);
      if (!cand) throw notFound('Candidate not found');
      if (cand.onboardedEmployeeId) {
        throw conflict('Candidate has already been onboarded as an employee');
      }

      const updated = await recruitmentStore.updateCandidateStage(id, {
        stage: parsed.data.stage,
        interviewAt: parsed.data.interviewAtIso ? new Date(parsed.data.interviewAtIso) : undefined,
        interviewerId: parsed.data.interviewerId,
        evaluationScore: parsed.data.evaluationScore,
        evaluationNotes: parsed.data.evaluationNotes,
      });

      await auditStore.record({
        actorUserId: request.authUser!.userId,
        action: 'CANDIDATE_STAGE_UPDATED',
        entityType: 'CandidateApplication',
        entityId: id,
        afterJson: { stage: updated.stage, evaluationScore: updated.evaluationScore },
        ipAddress: request.ip,
      });

      return reply.send({ success: true, data: updated, requestId: request.requestId });
    },
  );

  app.post(
    '/recruitment/candidates/:id/onboard',
    { preHandler: [authenticate, requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = CandidateOnboardSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid onboarding payload', { issues: parsed.error.flatten() });
      }

      const cand = await recruitmentStore.findCandidateById(id);
      if (!cand) throw notFound('Candidate not found');
      if (cand.onboardedEmployeeId) {
        throw conflict('Candidate has already been onboarded');
      }
      if (cand.stage !== CandidateStage.HIRED) {
        throw conflict('Candidate must be in HIRED stage before onboarding');
      }

      const job = await recruitmentStore.findJobById(cand.jobPostingId);
      if (!job) throw notFound('Associated job posting not found');

      const result = await recruitmentStore.onboardCandidateAtomic({
        candidateId: cand.id,
        job,
        joiningDate: parsed.data.joiningDate,
        workerCategory: parsed.data.workerCategory,
        managerId: parsed.data.managerId ?? null,
        monthlyCtcPaise: parsed.data.monthlyCtcPaise,
        basicPaise: parsed.data.basicPaise,
        hraPaise: parsed.data.hraPaise,
        conveyancePaise: parsed.data.conveyancePaise,
        specialAllowancePaise: parsed.data.specialAllowancePaise,
        createdById: request.authUser!.userId,
      });

      await auditStore.record({
        actorUserId: request.authUser!.userId,
        action: 'CANDIDATE_ONBOARDED',
        entityType: 'CandidateApplication',
        entityId: cand.id,
        afterJson: { employeeId: result.employeeId, employeeCode: result.employeeCode },
        ipAddress: request.ip,
      });

      return reply.code(201).send({ success: true, data: result, requestId: request.requestId });
    },
  );
}
