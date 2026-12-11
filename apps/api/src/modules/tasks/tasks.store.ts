import crypto from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { TaskPriority, TaskStatus } from '@sukhochaya/shared';

export interface TaskRecord {
  id: string;
  title: string;
  description: string | null;
  departmentId: string | null;
  assigneeId: string;
  createdById: string;
  priority: TaskPriority;
  status: TaskStatus;
  dueDate: Date;
  completedAt: Date | null;
  progressPct: number;
  reminderSent: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface TaskCommentRecord {
  id: string;
  taskId: string;
  authorId: string;
  body: string;
  createdAt: Date;
}

export interface TaskStore {
  createTask(input: {
    title: string;
    description: string | null;
    departmentId: string | null;
    assigneeId: string;
    createdById: string;
    priority: TaskPriority;
    dueDate: Date;
  }): Promise<TaskRecord>;
  findById(id: string): Promise<TaskRecord | null>;
  list(filters: {
    allowedEmployeeIds?: string[];
    assigneeId?: string;
    departmentId?: string;
    status?: TaskStatus;
    priority?: TaskPriority;
    overdueBefore?: Date;
  }): Promise<TaskRecord[]>;
  updateStatus(
    id: string,
    patch: { status: TaskStatus; progressPct: number; completedAt: Date | null },
  ): Promise<TaskRecord>;
  addComment(input: { taskId: string; authorId: string; body: string }): Promise<TaskCommentRecord>;
  listComments(taskId: string): Promise<TaskCommentRecord[]>;
  findDueForReminder(now: Date, horizonHours: number): Promise<TaskRecord[]>;
  markReminderSent(taskIds: string[]): Promise<number>;
}

export class PrismaTaskStore implements TaskStore {
  constructor(private readonly prisma: PrismaClient) {}

  async createTask(input: {
    title: string;
    description: string | null;
    departmentId: string | null;
    assigneeId: string;
    createdById: string;
    priority: TaskPriority;
    dueDate: Date;
  }): Promise<TaskRecord> {
    const r = await this.prisma.task.create({ data: input });
    return { ...r, priority: r.priority as TaskPriority, status: r.status as TaskStatus };
  }

  async findById(id: string): Promise<TaskRecord | null> {
    const r = await this.prisma.task.findUnique({ where: { id } });
    if (!r) return null;
    return { ...r, priority: r.priority as TaskPriority, status: r.status as TaskStatus };
  }

  async list(filters: {
    allowedEmployeeIds?: string[];
    assigneeId?: string;
    departmentId?: string;
    status?: TaskStatus;
    priority?: TaskPriority;
    overdueBefore?: Date;
  }): Promise<TaskRecord[]> {
    const rows = await this.prisma.task.findMany({
      where: {
        ...(filters.allowedEmployeeIds ? { assigneeId: { in: filters.allowedEmployeeIds } } : {}),
        ...(filters.assigneeId ? { assigneeId: filters.assigneeId } : {}),
        ...(filters.departmentId ? { departmentId: filters.departmentId } : {}),
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.priority ? { priority: filters.priority } : {}),
        ...(filters.overdueBefore
          ? {
              dueDate: { lt: filters.overdueBefore },
              status: { notIn: ['COMPLETED', 'CANCELLED'] },
            }
          : {}),
      },
      orderBy: [{ dueDate: 'asc' }],
    });
    return rows.map((r) => ({
      ...r,
      priority: r.priority as TaskPriority,
      status: r.status as TaskStatus,
    }));
  }

  async updateStatus(
    id: string,
    patch: { status: TaskStatus; progressPct: number; completedAt: Date | null },
  ): Promise<TaskRecord> {
    const r = await this.prisma.task.update({ where: { id }, data: patch });
    return { ...r, priority: r.priority as TaskPriority, status: r.status as TaskStatus };
  }

  async addComment(input: { taskId: string; authorId: string; body: string }) {
    return this.prisma.taskComment.create({ data: input });
  }

  async listComments(taskId: string) {
    return this.prisma.taskComment.findMany({
      where: { taskId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async findDueForReminder(now: Date, horizonHours: number): Promise<TaskRecord[]> {
    const horizon = new Date(now.getTime() + horizonHours * 3_600_000);
    const rows = await this.prisma.task.findMany({
      where: {
        reminderSent: false,
        status: { in: ['TODO', 'IN_PROGRESS', 'IN_REVIEW'] },
        dueDate: { gte: now, lte: horizon },
      },
    });
    return rows.map((r) => ({
      ...r,
      priority: r.priority as TaskPriority,
      status: r.status as TaskStatus,
    }));
  }

  async markReminderSent(taskIds: string[]): Promise<number> {
    if (taskIds.length === 0) return 0;
    const res = await this.prisma.task.updateMany({
      where: { id: { in: taskIds }, reminderSent: false },
      data: { reminderSent: true },
    });
    return res.count;
  }
}

export class InMemoryTaskStore implements TaskStore {
  public readonly tasks = new Map<string, TaskRecord>();
  public readonly comments = new Map<string, TaskCommentRecord[]>();

  async createTask(input: {
    title: string;
    description: string | null;
    departmentId: string | null;
    assigneeId: string;
    createdById: string;
    priority: TaskPriority;
    dueDate: Date;
  }): Promise<TaskRecord> {
    const now = new Date();
    const rec: TaskRecord = {
      ...input,
      id: `tsk_${crypto.randomBytes(6).toString('hex')}`,
      status: TaskStatus.TODO,
      completedAt: null,
      progressPct: 0,
      reminderSent: false,
      createdAt: now,
      updatedAt: now,
    };
    this.tasks.set(rec.id, rec);
    return { ...rec };
  }

  async findById(id: string): Promise<TaskRecord | null> {
    const t = this.tasks.get(id);
    return t ? { ...t } : null;
  }

  async list(filters: {
    allowedEmployeeIds?: string[];
    assigneeId?: string;
    departmentId?: string;
    status?: TaskStatus;
    priority?: TaskPriority;
    overdueBefore?: Date;
  }): Promise<TaskRecord[]> {
    return Array.from(this.tasks.values())
      .filter((t) => {
        if (filters.allowedEmployeeIds && !filters.allowedEmployeeIds.includes(t.assigneeId)) return false;
        if (filters.assigneeId && t.assigneeId !== filters.assigneeId) return false;
        if (filters.departmentId && t.departmentId !== filters.departmentId) return false;
        if (filters.status && t.status !== filters.status) return false;
        if (filters.priority && t.priority !== filters.priority) return false;
        if (filters.overdueBefore) {
          if (t.status === TaskStatus.COMPLETED || t.status === TaskStatus.CANCELLED) return false;
          if (t.dueDate >= filters.overdueBefore) return false;
        }
        return true;
      })
      .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());
  }

  async updateStatus(
    id: string,
    patch: { status: TaskStatus; progressPct: number; completedAt: Date | null },
  ): Promise<TaskRecord> {
    const t = this.tasks.get(id)!;
    t.status = patch.status;
    t.progressPct = patch.progressPct;
    t.completedAt = patch.completedAt;
    t.updatedAt = new Date();
    return { ...t };
  }

  async addComment(input: { taskId: string; authorId: string; body: string }) {
    const rec: TaskCommentRecord = {
      id: `cmt_${crypto.randomBytes(6).toString('hex')}`,
      ...input,
      createdAt: new Date(),
    };
    const list = this.comments.get(input.taskId) ?? [];
    list.push(rec);
    this.comments.set(input.taskId, list);
    return { ...rec };
  }

  async listComments(taskId: string) {
    return [...(this.comments.get(taskId) ?? [])];
  }

  async findDueForReminder(now: Date, horizonHours: number): Promise<TaskRecord[]> {
    const horizon = new Date(now.getTime() + horizonHours * 3_600_000);
    return Array.from(this.tasks.values()).filter(
      (t) =>
        !t.reminderSent &&
        (t.status === TaskStatus.TODO ||
          t.status === TaskStatus.IN_PROGRESS ||
          t.status === TaskStatus.IN_REVIEW) &&
        t.dueDate >= now &&
        t.dueDate <= horizon,
    );
  }

  async markReminderSent(taskIds: string[]): Promise<number> {
    let count = 0;
    for (const id of taskIds) {
      const t = this.tasks.get(id);
      if (t && !t.reminderSent) {
        t.reminderSent = true;
        count += 1;
      }
    }
    return count;
  }
}
