import type { FastifyInstance } from 'fastify';
import { CreateEmployeeSchema, Role } from '@sukhochaya/shared';
import { z } from 'zod';
import {
  assertCanAccessEmployee,
  canReadSensitiveCompensation,
  requireRoles,
} from '../../plugins/auth.js';
import type { AuditStore } from '../audit/audit.store.js';
import type { EmployeeRecord, EmployeeStore } from './employees.store.js';
import { badRequest, forbidden, notFound } from '../../utils/errors.js';

function sanitizeEmployeeForViewer(
  emp: EmployeeRecord,
  canViewSensitive: boolean,
) {
  if (canViewSensitive) return emp;
  return {
    ...emp,
    panNumber: emp.panNumber ? 'REDACTED' : null,
    aadhaarLast4: null,
    uanNumber: null,
    esicNumber: null,
    bankAccountNumber: null,
    bankIfsc: null,
  };
}

const PatchEmployeeSchema = z.object({
  departmentId: z.string().min(1).optional(),
  designationId: z.string().min(1).optional(),
  locationId: z.string().min(1).optional(),
  managerId: z.string().nullable().optional(),
  isOvertimeEligible: z.boolean().optional(),
  allowMobilePunch: z.boolean().optional(),
});

const AttachDocumentSchema = z.object({
  docType: z.enum([
    'AADHAAR',
    'PAN',
    'PHOTO',
    'OFFER_LETTER',
    'EXPERIENCE',
    'EDUCATION',
    'BANK_PASSBOOK',
  ]),
  fileName: z.string().trim().min(1).max(200),
  storageKey: z.string().min(5).max(400),
  mimeType: z.enum(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']),
  sizeBytes: z.number().int().positive().max(10 * 1024 * 1024),
});

export function registerEmployeeRoutes(
  app: FastifyInstance,
  deps: {
    employeeStore: EmployeeStore;
    auditStore: AuditStore;
    authenticate: (req: any, reply: any) => Promise<void>;
  },
) {
  const { employeeStore, auditStore, authenticate } = deps;

  app.get('/employees/colleagues', { preHandler: [authenticate] }, async (request, reply) => {
    const list = await employeeStore.list({});
    const selfId = request.authUser!.employeeId;
    const colleagues = list
      .filter((e) => e.id !== selfId)
      .map((e) => ({
        id: e.id,
        employeeCode: e.employeeCode,
        firstName: e.firstName,
        lastName: e.lastName,
        departmentId: e.departmentId,
      }));
    return reply.send({ success: true, data: colleagues, requestId: request.requestId });
  });

  app.get(
    '/employees',
    { preHandler: [authenticate, requireRoles(Role.MANAGER, Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const q = request.query as { search?: string; departmentId?: string; locationId?: string };
      const scope = request.accessScope!;
      const allowedEmployeeIds = scope.level === 'TEAM' ? scope.employeeIds : undefined;

      const list = await employeeStore.list({
        allowedEmployeeIds,
        search: q.search,
        departmentId: q.departmentId,
        locationId: q.locationId,
      });

      const sanitized = list.map((emp) =>
        sanitizeEmployeeForViewer(emp, canReadSensitiveCompensation(request.authUser!, emp.id)),
      );
      return reply.send({ success: true, data: sanitized, requestId: request.requestId });
    },
  );

  app.post(
    '/employees',
    { preHandler: [authenticate, requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const parsed = CreateEmployeeSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid employee registration payload', { issues: parsed.error.flatten() });
      }
      if (
        request.authUser!.role === Role.HR_ADMIN &&
        (parsed.data.role === Role.SUPER_ADMIN || parsed.data.role === Role.HR_ADMIN)
      ) {
        throw forbidden('Only Super Admin can register HR Admin or Super Admin accounts');
      }
      const created = await employeeStore.createAtomic({
        ...parsed.data,
        tempPassword: `Skc@${parsed.data.phone.slice(-4)}1`,
      });

      await auditStore.record({
        actorUserId: request.authUser!.userId,
        action: 'EMPLOYEE_CREATED',
        entityType: 'Employee',
        entityId: created.id,
        afterJson: { employeeCode: created.employeeCode, departmentId: created.departmentId },
        ipAddress: request.ip,
      });

      return reply.code(201).send({
        success: true,
        data: created,
        requestId: request.requestId,
      });
    },
  );

  app.get('/employees/:id', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    assertCanAccessEmployee(request.accessScope, id);

    const emp = await employeeStore.findById(id);
    if (!emp) throw notFound('Employee not found');

    const sensitive = canReadSensitiveCompensation(request.authUser!, emp.id);
    return reply.send({
      success: true,
      data: sanitizeEmployeeForViewer(emp, sensitive),
      requestId: request.requestId,
    });
  });

  app.patch(
    '/employees/:id',
    { preHandler: [authenticate, requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = PatchEmployeeSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid update payload', { issues: parsed.error.flatten() });
      }

      const existing = await employeeStore.findById(id);
      if (!existing) throw notFound('Employee not found');
      if (existing.role === Role.SUPER_ADMIN && request.authUser!.role === Role.HR_ADMIN) {
        throw forbidden('HR Admin cannot modify a Super Admin employee profile');
      }

      // Manager hierarchy cycle guard
      if (parsed.data.managerId !== undefined && parsed.data.managerId !== null) {
        if (parsed.data.managerId === id) {
          throw badRequest('An employee cannot be assigned as their own manager');
        }
        let cursor: string | null = parsed.data.managerId;
        const visited = new Set<string>([id]);
        while (cursor) {
          if (visited.has(cursor)) {
            throw badRequest('Manager hierarchy cycle detected');
          }
          visited.add(cursor);
          const mgr = await employeeStore.findById(cursor);
          cursor = mgr?.managerId ?? null;
        }
      }

      const updated = await employeeStore.update(id, parsed.data);
      await auditStore.record({
        actorUserId: request.authUser!.userId,
        action: 'EMPLOYEE_UPDATED',
        entityType: 'Employee',
        entityId: id,
        beforeJson: existing,
        afterJson: updated,
        ipAddress: request.ip,
      });

      return reply.send({ success: true, data: updated, requestId: request.requestId });
    },
  );

  app.get('/employees/:id/documents', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    assertCanAccessEmployee(request.accessScope, id);
    const docs = await employeeStore.listDocuments(id);
    return reply.send({ success: true, data: docs, requestId: request.requestId });
  });

  app.post(
    '/employees/:id/documents',
    { preHandler: [authenticate, requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const emp = await employeeStore.findById(id);
      if (!emp) throw notFound('Employee not found');

      const parsed = AttachDocumentSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid document metadata', { issues: parsed.error.flatten() });
      }
      const created = await employeeStore.addDocument({
        employeeId: id,
        ...parsed.data,
      });
      return reply.code(201).send({ success: true, data: created, requestId: request.requestId });
    },
  );

  app.patch(
    '/employees/:id/documents/:docId/verify',
    { preHandler: [authenticate, requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const { docId } = request.params as { id: string; docId: string };
      const verified = await employeeStore.verifyDocument(docId, request.authUser!.userId);
      if (!verified) throw notFound('Document not found');

      await auditStore.record({
        actorUserId: request.authUser!.userId,
        action: 'EMPLOYEE_DOCUMENT_VERIFIED',
        entityType: 'EmployeeDocument',
        entityId: docId,
        afterJson: { employeeId: verified.employeeId, docType: verified.docType },
        ipAddress: request.ip,
      });

      return reply.send({ success: true, data: verified, requestId: request.requestId });
    },
  );
}
