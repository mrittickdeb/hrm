import type { FastifyInstance } from 'fastify';
import {
  NotificationType,
  Role,
  TaskCommentCreateSchema,
  TaskCreateSchema,
  TaskPriority,
  TaskStatus,
  TaskStatusUpdateSchema,
} from '@sukhochaya/shared';
import { assertCanAccessEmployee, requireRoles } from '../../plugins/auth.js';
import type { AuditStore } from '../audit/audit.store.js';
import type { EmployeeStore } from '../employees/employees.store.js';
import type { NotificationStore } from '../notifications/notifications.store.js';
import type { TaskStore } from './tasks.store.js';
import { badRequest, conflict, forbidden, notFound } from '../../utils/errors.js';

export function registerTaskRoutes(
  app: FastifyInstance,
  deps: {
    taskStore: TaskStore;
    employeeStore: EmployeeStore;
    notificationStore: NotificationStore;
    auditStore: AuditStore;
    authenticate: (req: any, reply: any) => Promise<void>;
  },
) {
  const { taskStore, employeeStore, notificationStore, auditStore, authenticate } = deps;

  app.get('/tasks', { preHandler: [authenticate] }, async (request, reply) => {
    const q = request.query as {
      assigneeId?: string;
      departmentId?: string;
      status?: TaskStatus;
      priority?: TaskPriority;
      overdue?: string;
    };

    if (q.assigneeId) {
      assertCanAccessEmployee(request.accessScope, q.assigneeId);
    }

    const scope = request.accessScope!;
    const allowedEmployeeIds =
      scope.level === 'SELF'
        ? [scope.employeeId]
        : scope.level === 'TEAM'
          ? scope.employeeIds
          : undefined;

    const tasks = await taskStore.list({
      allowedEmployeeIds,
      assigneeId: q.assigneeId,
      departmentId: q.departmentId,
      status: q.status,
      priority: q.priority,
      overdueBefore: q.overdue === 'true' ? new Date() : undefined,
    });

    return reply.send({ success: true, data: tasks, requestId: request.requestId });
  });

  app.post(
    '/tasks',
    { preHandler: [authenticate, requireRoles(Role.MANAGER, Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const creatorEmpId = request.authUser!.employeeId;
      if (!creatorEmpId) throw forbidden('User has no linked employee profile');

      const parsed = TaskCreateSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid task creation payload', { issues: parsed.error.flatten() });
      }
      assertCanAccessEmployee(request.accessScope, parsed.data.assigneeId);

      const assignee = await employeeStore.findById(parsed.data.assigneeId);
      if (!assignee) throw notFound('Assignee employee not found');

      const created = await taskStore.createTask({
        title: parsed.data.title,
        description: parsed.data.description ?? null,
        departmentId: parsed.data.departmentId ?? assignee.departmentId,
        assigneeId: assignee.id,
        createdById: creatorEmpId,
        priority: parsed.data.priority,
        dueDate: new Date(parsed.data.dueDateIso),
      });

      await notificationStore.createNotification({
        userId: assignee.userId,
        type: NotificationType.TASK,
        title: 'New task assigned',
        body: `${created.title} (${created.priority})`,
        deepLink: `/modules/tasks?id=${created.id}`,
      });

      await auditStore.record({
        actorUserId: request.authUser!.userId,
        action: 'TASK_CREATED',
        entityType: 'Task',
        entityId: created.id,
        afterJson: { assigneeId: created.assigneeId, priority: created.priority },
        ipAddress: request.ip,
      });

      return reply.code(201).send({ success: true, data: created, requestId: request.requestId });
    },
  );

  app.patch('/tasks/:id/status', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = TaskStatusUpdateSchema.safeParse(request.body);
    if (!parsed.success) {
      throw badRequest('Invalid task status payload', { issues: parsed.error.flatten() });
    }

    const task = await taskStore.findById(id);
    if (!task) throw notFound('Task not found');
    assertCanAccessEmployee(request.accessScope, task.assigneeId);

    if (task.status === TaskStatus.CANCELLED && parsed.data.status === TaskStatus.COMPLETED) {
      throw conflict('Cancelled tasks cannot be marked completed directly');
    }

    const nextStatus = parsed.data.status;
    const progressPct =
      nextStatus === TaskStatus.COMPLETED
        ? 100
        : parsed.data.progressPct ?? task.progressPct;
    const completedAt =
      nextStatus === TaskStatus.COMPLETED ? task.completedAt ?? new Date() : null;

    const updated = await taskStore.updateStatus(id, {
      status: nextStatus,
      progressPct,
      completedAt,
    });
    return reply.send({ success: true, data: updated, requestId: request.requestId });
  });

  app.post('/tasks/:id/comments', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const authorId = request.authUser!.employeeId;
    if (!authorId) throw forbidden('User has no linked employee profile');

    const parsed = TaskCommentCreateSchema.safeParse(request.body);
    if (!parsed.success) {
      throw badRequest('Invalid comment body', { issues: parsed.error.flatten() });
    }

    const task = await taskStore.findById(id);
    if (!task) throw notFound('Task not found');
    assertCanAccessEmployee(request.accessScope, task.assigneeId);

    const comment = await taskStore.addComment({
      taskId: id,
      authorId,
      body: parsed.data.body,
    });
    return reply.code(201).send({ success: true, data: comment, requestId: request.requestId });
  });

  app.get('/tasks/:id/comments', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const task = await taskStore.findById(id);
    if (!task) throw notFound('Task not found');
    assertCanAccessEmployee(request.accessScope, task.assigneeId);
    const comments = await taskStore.listComments(id);
    return reply.send({ success: true, data: comments, requestId: request.requestId });
  });

  app.get(
    '/tasks/reports/completion',
    { preHandler: [authenticate, requireRoles(Role.MANAGER, Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const scope = request.accessScope!;
      const allowedEmployeeIds = scope.level === 'TEAM' ? scope.employeeIds : undefined;
      const tasks = await taskStore.list({ allowedEmployeeIds });

      const now = new Date();
      let completed = 0;
      let inProgress = 0;
      let todo = 0;
      let overdue = 0;

      for (const t of tasks) {
        if (t.status === TaskStatus.COMPLETED) completed++;
        else if (t.status === TaskStatus.IN_PROGRESS || t.status === TaskStatus.IN_REVIEW) {
          inProgress++;
          if (t.dueDate < now) overdue++;
        } else if (t.status === TaskStatus.TODO) {
          todo++;
          if (t.dueDate < now) overdue++;
        }
      }

      const completionRatePct =
        tasks.length > 0 ? Math.round((completed / tasks.length) * 1000) / 10 : 0;

      return reply.send({
        success: true,
        data: {
          totalTasks: tasks.length,
          completed,
          inProgress,
          todo,
          overdue,
          completionRatePct,
        },
        requestId: request.requestId,
      });
    },
  );
}
