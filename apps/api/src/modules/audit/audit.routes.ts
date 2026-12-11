import type { FastifyInstance } from 'fastify';
import { CursorPaginationSchema, Role } from '@sukhochaya/shared';
import { z } from 'zod';
import { requireRoles } from '../../plugins/auth.js';
import type { AuditStore } from './audit.store.js';
import { badRequest } from '../../utils/errors.js';

const AuditQuerySchema = CursorPaginationSchema.extend({
  entityType: z.string().optional(),
  actorUserId: z.string().optional(),
});

export function registerAuditRoutes(
  app: FastifyInstance,
  deps: {
    auditStore: AuditStore;
    authenticate: (req: any, reply: any) => Promise<void>;
  },
) {
  app.get(
    '/audit-logs',
    {
      preHandler: [deps.authenticate, requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN)],
    },
    async (request, reply) => {
      const parsed = AuditQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        throw badRequest('Invalid audit query parameters', { issues: parsed.error.flatten() });
      }
      const { entityType, actorUserId, limit, cursor } = parsed.data;
      const result = await deps.auditStore.list({ entityType, actorUserId, limit, cursor });
      return reply.send({
        success: true,
        data: result.items,
        meta: {
          cursor: result.nextCursor,
          hasMore: result.nextCursor !== null,
        },
        requestId: request.requestId,
      });
    },
  );
}
