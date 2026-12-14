import crypto from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import {
  ApprovalStatus,
  ErrorCode,
  LeaveCode,
  parseCalendarDate,
} from '@sukhochaya/shared';
import {
  hasOverlappingLeave,
  type ExistingLeaveSpan,
  type LeavePolicyInput,
} from './leave.engine.js';
import { conflict } from '../../utils/errors.js';

export interface LeaveBalanceRecord {
  id: string;
  employeeId: string;
  year: number;
  leaveCode: LeaveCode;
  opening: number;
  accrued: number;
  used: number;
  pending: number;
  lapsed: number;
}

export interface LeaveRequestRecord {
  id: string;
  employeeId: string;
  leaveCode: LeaveCode;
  startDate: string;
  endDate: string;
  isStartHalfDay: boolean;
  startHalfSlot?: 'FIRST_HALF' | 'SECOND_HALF';
  isEndHalfDay: boolean;
  endHalfSlot?: 'FIRST_HALF' | 'SECOND_HALF';
  totalDays: number;
  sandwichDays: number;
  reason: string;
  attachmentKey: string | null;
  status: ApprovalStatus;
  approverId: string | null;
  rejectionReason: string | null;
  reviewedAt: Date | null;
  cancelledAt: Date | null;
  createdAt: Date;
}

export interface HolidayRecord {
  id: string;
  name: string;
  date: string;
  locationId: string | null;
  isOptional: boolean;
  year: number;
}

export interface LeaveStore {
  getPolicy(code: LeaveCode): Promise<LeavePolicyInput>;
  listBalances(employeeId: string, year: number): Promise<LeaveBalanceRecord[]>;
  listHolidays(year: number, locationId?: string | null): Promise<HolidayRecord[]>;
  createHoliday(input: Omit<HolidayRecord, 'id'>): Promise<HolidayRecord>;
  listRequests(filters: {
    allowedEmployeeIds?: string[];
    employeeId?: string;
    status?: ApprovalStatus;
  }): Promise<LeaveRequestRecord[]>;
  findRequestById(id: string): Promise<LeaveRequestRecord | null>;
  countDepartmentOverlappingApprovedLeaves(params: {
    departmentId: string;
    excludeEmployeeId: string;
    startDate: string;
    endDate: string;
  }): Promise<number>;
  createRequestAtomic(input: {
    employeeId: string;
    year: number;
    leaveCode: LeaveCode;
    startDate: string;
    endDate: string;
    isStartHalfDay: boolean;
    startHalfSlot?: 'FIRST_HALF' | 'SECOND_HALF';
    isEndHalfDay: boolean;
    endHalfSlot?: 'FIRST_HALF' | 'SECOND_HALF';
    totalDays: number;
    sandwichDays: number;
    reason: string;
    attachmentKey?: string | null;
    skipBalanceCheck: boolean; // True for LOP
  }): Promise<LeaveRequestRecord>;
  reviewRequestAtomic(params: {
    requestId: string;
    decision: typeof ApprovalStatus.APPROVED | typeof ApprovalStatus.REJECTED;
    approverId: string;
    rejectionReason?: string | null;
  }): Promise<LeaveRequestRecord>;
  cancelRequestAtomic(params: {
    requestId: string;
  }): Promise<LeaveRequestRecord>;
}

const DEFAULT_POLICIES: Record<LeaveCode, LeavePolicyInput> = {
  CL: { code: 'CL', annualQuota: 8, allowHalfDay: true, applySandwichRule: true, allowNegative: false, requireDocAfterDays: null },
  SL: { code: 'SL', annualQuota: 7, allowHalfDay: true, applySandwichRule: false, allowNegative: false, requireDocAfterDays: 2 },
  EL: { code: 'EL', annualQuota: 15, allowHalfDay: false, applySandwichRule: true, allowNegative: false, requireDocAfterDays: null },
  COMP_OFF: { code: 'COMP_OFF', annualQuota: 0, allowHalfDay: true, applySandwichRule: false, allowNegative: false, requireDocAfterDays: null },
  LOP: { code: 'LOP', annualQuota: 365, allowHalfDay: true, applySandwichRule: false, allowNegative: true, requireDocAfterDays: null },
};

export class PrismaLeaveStore implements LeaveStore {
  constructor(private readonly prisma: PrismaClient) {}

  async getPolicy(code: LeaveCode): Promise<LeavePolicyInput> {
    const p = await this.prisma.leavePolicy.findUnique({ where: { code } });
    if (!p) return DEFAULT_POLICIES[code];
    return {
      code: p.code,
      annualQuota: Number(p.annualQuota),
      allowHalfDay: p.allowHalfDay,
      applySandwichRule: p.applySandwichRule,
      allowNegative: p.allowNegative,
      requireDocAfterDays: p.requireDocAfterDays,
    };
  }

  async listBalances(employeeId: string, year: number): Promise<LeaveBalanceRecord[]> {
    const rows = await this.prisma.leaveBalance.findMany({
      where: { employeeId, year },
      orderBy: { leaveCode: 'asc' },
    });
    return rows.map((r) => ({
      id: r.id,
      employeeId: r.employeeId,
      year: r.year,
      leaveCode: r.leaveCode as LeaveCode,
      opening: Number(r.opening),
      accrued: Number(r.accrued),
      used: Number(r.used),
      pending: Number(r.pending),
      lapsed: Number(r.lapsed),
    }));
  }

  async listHolidays(year: number, locationId?: string | null): Promise<HolidayRecord[]> {
    const rows = await this.prisma.holiday.findMany({
      where: {
        year,
        ...(locationId ? { OR: [{ locationId: null }, { locationId }] } : {}),
      },
      orderBy: { date: 'asc' },
    });
    return rows.map((h) => ({
      id: h.id,
      name: h.name,
      date: h.date.toISOString().slice(0, 10),
      locationId: h.locationId,
      isOptional: h.isOptional,
      year: h.year,
    }));
  }

  async createHoliday(input: Omit<HolidayRecord, 'id'>): Promise<HolidayRecord> {
    const h = await this.prisma.holiday.create({
      data: {
        name: input.name,
        date: parseCalendarDate(input.date),
        locationId: input.locationId,
        isOptional: input.isOptional,
        year: input.year,
      },
    });
    return { ...input, id: h.id };
  }

  private mapRequest(r: any): LeaveRequestRecord {
    return {
      id: r.id,
      employeeId: r.employeeId,
      leaveCode: r.leaveCode as LeaveCode,
      startDate: r.startDate.toISOString().slice(0, 10),
      endDate: r.endDate.toISOString().slice(0, 10),
      isStartHalfDay: r.isStartHalfDay,
      isEndHalfDay: r.isEndHalfDay,
      totalDays: Number(r.totalDays),
      sandwichDays: Number(r.sandwichDays),
      reason: r.reason,
      attachmentKey: r.attachmentKey,
      status: r.status as ApprovalStatus,
      approverId: r.approverId,
      rejectionReason: r.rejectionReason,
      reviewedAt: r.reviewedAt,
      cancelledAt: r.cancelledAt,
      createdAt: r.createdAt,
    };
  }

  async listRequests(filters: {
    allowedEmployeeIds?: string[];
    employeeId?: string;
    status?: ApprovalStatus;
  }): Promise<LeaveRequestRecord[]> {
    const rows = await this.prisma.leaveRequest.findMany({
      where: {
        ...(filters.allowedEmployeeIds ? { employeeId: { in: filters.allowedEmployeeIds } } : {}),
        ...(filters.employeeId ? { employeeId: filters.employeeId } : {}),
        ...(filters.status ? { status: filters.status } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => this.mapRequest(r));
  }

  async findRequestById(id: string): Promise<LeaveRequestRecord | null> {
    const r = await this.prisma.leaveRequest.findUnique({ where: { id } });
    return r ? this.mapRequest(r) : null;
  }

  async countDepartmentOverlappingApprovedLeaves(params: {
    departmentId: string;
    excludeEmployeeId: string;
    startDate: string;
    endDate: string;
  }): Promise<number> {
    return this.prisma.leaveRequest.count({
      where: {
        status: 'APPROVED',
        employeeId: { not: params.excludeEmployeeId },
        employee: { departmentId: params.departmentId },
        startDate: { lte: parseCalendarDate(params.endDate) },
        endDate: { gte: parseCalendarDate(params.startDate) },
      },
    });
  }

  async createRequestAtomic(input: {
    employeeId: string;
    year: number;
    leaveCode: LeaveCode;
    startDate: string;
    endDate: string;
    isStartHalfDay: boolean;
    startHalfSlot?: 'FIRST_HALF' | 'SECOND_HALF';
    isEndHalfDay: boolean;
    endHalfSlot?: 'FIRST_HALF' | 'SECOND_HALF';
    totalDays: number;
    sandwichDays: number;
    reason: string;
    attachmentKey?: string | null;
    skipBalanceCheck: boolean;
  }): Promise<LeaveRequestRecord> {
    const created = await this.prisma.$transaction(async (tx) => {
      // Lock balance row FOR UPDATE if applicable
      if (!input.skipBalanceCheck) {
        const lockedRows = await tx.$queryRaw<
          Array<{ id: string; opening: string; accrued: string; used: string; pending: string; lapsed: string }>
        >`
          SELECT id, opening, accrued, used, pending, lapsed
          FROM "LeaveBalance"
          WHERE "employeeId" = ${input.employeeId}
            AND year = ${input.year}
            AND "leaveCode" = ${input.leaveCode}::"LeaveCode"
          FOR UPDATE
        `;
        const bal = lockedRows[0];
        const available = bal
          ? Number(bal.opening) + Number(bal.accrued) - Number(bal.used) - Number(bal.pending) - Number(bal.lapsed)
          : 0;
        if (!bal || available < input.totalDays) {
          throw conflict(
            `Available ${input.leaveCode} balance (${available}) is less than requested (${input.totalDays}).`,
            ErrorCode.INSUFFICIENT_LEAVE_BALANCE,
            { available, requested: input.totalDays },
          );
        }

        await tx.leaveBalance.update({
          where: { id: bal.id },
          data: { pending: { increment: input.totalDays }, version: { increment: 1 } },
        });
      }

      const existing = await tx.leaveRequest.findMany({
        where: {
          employeeId: input.employeeId,
          status: { in: ['PENDING', 'APPROVED'] },
          startDate: { lte: parseCalendarDate(input.endDate) },
          endDate: { gte: parseCalendarDate(input.startDate) },
        },
      });
      const spans: ExistingLeaveSpan[] = existing.map((e) => ({
        id: e.id,
        startDate: e.startDate.toISOString().slice(0, 10),
        endDate: e.endDate.toISOString().slice(0, 10),
        isStartHalfDay: e.isStartHalfDay,
        isEndHalfDay: e.isEndHalfDay,
      }));
      if (
        hasOverlappingLeave(
          {
            startDate: input.startDate,
            endDate: input.endDate,
            isStartHalfDay: input.isStartHalfDay,
            startHalfSlot: input.startHalfSlot,
            isEndHalfDay: input.isEndHalfDay,
            endHalfSlot: input.endHalfSlot,
          },
          spans,
        )
      ) {
        throw conflict('Overlapping leave request already exists', ErrorCode.OVERLAPPING_LEAVE);
      }

      return tx.leaveRequest.create({
        data: {
          employeeId: input.employeeId,
          leaveCode: input.leaveCode,
          startDate: parseCalendarDate(input.startDate),
          endDate: parseCalendarDate(input.endDate),
          isStartHalfDay: input.isStartHalfDay,
          isEndHalfDay: input.isEndHalfDay,
          totalDays: input.totalDays,
          sandwichDays: input.sandwichDays,
          reason: input.reason,
          attachmentKey: input.attachmentKey ?? null,
        },
      });
    }, { maxWait: 10_000, timeout: 20_000 });

    return this.mapRequest(created);
  }

  async reviewRequestAtomic(params: {
    requestId: string;
    decision: typeof ApprovalStatus.APPROVED | typeof ApprovalStatus.REJECTED;
    approverId: string;
    rejectionReason?: string | null;
  }): Promise<LeaveRequestRecord> {
    const updated = await this.prisma.$transaction(async (tx) => {
      const req = await tx.leaveRequest.findUnique({ where: { id: params.requestId } });
      if (!req || req.status !== 'PENDING') {
        throw conflict('Leave request is no longer pending');
      }

      if (req.leaveCode !== 'LOP') {
        const year = req.startDate.getUTCFullYear();
        const bal = await tx.leaveBalance.findUnique({
          where: {
            employeeId_year_leaveCode: {
              employeeId: req.employeeId,
              year,
              leaveCode: req.leaveCode,
            },
          },
        });
        if (bal) {
          await tx.leaveBalance.update({
            where: { id: bal.id },
            data: {
              pending: { decrement: Number(req.totalDays) },
              ...(params.decision === 'APPROVED' ? { used: { increment: Number(req.totalDays) } } : {}),
              version: { increment: 1 },
            },
          });
        }
      }

      return tx.leaveRequest.update({
        where: { id: params.requestId },
        data: {
          status: params.decision,
          approverId: params.approverId,
          rejectionReason: params.rejectionReason ?? null,
          reviewedAt: new Date(),
        },
      });
    }, { maxWait: 10_000, timeout: 20_000 });

    return this.mapRequest(updated);
  }

  async cancelRequestAtomic(params: { requestId: string }): Promise<LeaveRequestRecord> {
    const updated = await this.prisma.$transaction(async (tx) => {
      const req = await tx.leaveRequest.findUnique({ where: { id: params.requestId } });
      if (!req || (req.status !== 'PENDING' && req.status !== 'APPROVED')) {
        throw conflict('Only pending or approved leaves can be cancelled');
      }

      if (req.leaveCode !== 'LOP') {
        const year = req.startDate.getUTCFullYear();
        const bal = await tx.leaveBalance.findUnique({
          where: {
            employeeId_year_leaveCode: {
              employeeId: req.employeeId,
              year,
              leaveCode: req.leaveCode,
            },
          },
        });
        if (bal) {
          await tx.leaveBalance.update({
            where: { id: bal.id },
            data:
              req.status === 'PENDING'
                ? { pending: { decrement: Number(req.totalDays) } }
                : { used: { decrement: Number(req.totalDays) } },
          });
        }
      }

      return tx.leaveRequest.update({
        where: { id: params.requestId },
        data: { status: 'CANCELLED', cancelledAt: new Date() },
      });
    }, { maxWait: 10_000, timeout: 20_000 });

    return this.mapRequest(updated);
  }
}

export class InMemoryLeaveStore implements LeaveStore {
  public readonly policies = new Map<LeaveCode, LeavePolicyInput>();
  public readonly balances = new Map<string, LeaveBalanceRecord>();
  public readonly requests = new Map<string, LeaveRequestRecord>();
  public readonly holidays: HolidayRecord[] = [];
  public readonly employeeDepartments = new Map<string, string>();
  private readonly locks = new Map<string, Promise<void>>();

  private async withEmployeeLock<T>(employeeId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(employeeId) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((res) => {
      release = res;
    });
    this.locks.set(employeeId, next);
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  async getPolicy(code: LeaveCode): Promise<LeavePolicyInput> {
    return this.policies.get(code) ?? DEFAULT_POLICIES[code];
  }

  async listBalances(employeeId: string, year: number): Promise<LeaveBalanceRecord[]> {
    return Array.from(this.balances.values()).filter(
      (b) => b.employeeId === employeeId && b.year === year,
    );
  }

  async listHolidays(year: number, locationId?: string | null): Promise<HolidayRecord[]> {
    return this.holidays.filter(
      (h) => h.year === year && (!locationId || h.locationId === null || h.locationId === locationId),
    );
  }

  async createHoliday(input: Omit<HolidayRecord, 'id'>): Promise<HolidayRecord> {
    const rec: HolidayRecord = { ...input, id: `hol_${crypto.randomBytes(6).toString('hex')}` };
    this.holidays.push(rec);
    return rec;
  }

  async listRequests(filters: {
    allowedEmployeeIds?: string[];
    employeeId?: string;
    status?: ApprovalStatus;
  }): Promise<LeaveRequestRecord[]> {
    return Array.from(this.requests.values())
      .filter((r) => {
        if (filters.allowedEmployeeIds && !filters.allowedEmployeeIds.includes(r.employeeId)) return false;
        if (filters.employeeId && r.employeeId !== filters.employeeId) return false;
        if (filters.status && r.status !== filters.status) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async findRequestById(id: string): Promise<LeaveRequestRecord | null> {
    const r = this.requests.get(id);
    return r ? { ...r } : null;
  }

  async countDepartmentOverlappingApprovedLeaves(params: {
    departmentId: string;
    excludeEmployeeId: string;
    startDate: string;
    endDate: string;
  }): Promise<number> {
    let count = 0;
    for (const r of this.requests.values()) {
      if (r.status !== ApprovalStatus.APPROVED) continue;
      if (r.employeeId === params.excludeEmployeeId) continue;
      if (this.employeeDepartments.get(r.employeeId) !== params.departmentId) continue;
      if (r.startDate <= params.endDate && r.endDate >= params.startDate) count += 1;
    }
    return count;
  }

  async createRequestAtomic(input: {
    employeeId: string;
    year: number;
    leaveCode: LeaveCode;
    startDate: string;
    endDate: string;
    isStartHalfDay: boolean;
    startHalfSlot?: 'FIRST_HALF' | 'SECOND_HALF';
    isEndHalfDay: boolean;
    endHalfSlot?: 'FIRST_HALF' | 'SECOND_HALF';
    totalDays: number;
    sandwichDays: number;
    reason: string;
    attachmentKey?: string | null;
    skipBalanceCheck: boolean;
  }): Promise<LeaveRequestRecord> {
    return this.withEmployeeLock(input.employeeId, async () => {
      const existing: ExistingLeaveSpan[] = [];
      for (const r of this.requests.values()) {
        if (
          r.employeeId === input.employeeId &&
          (r.status === ApprovalStatus.PENDING || r.status === ApprovalStatus.APPROVED)
        ) {
          existing.push({
            id: r.id,
            startDate: r.startDate,
            endDate: r.endDate,
            isStartHalfDay: r.isStartHalfDay,
            startHalfSlot: r.startHalfSlot,
            isEndHalfDay: r.isEndHalfDay,
            endHalfSlot: r.endHalfSlot,
          });
        }
      }

      if (
        hasOverlappingLeave(
          {
            startDate: input.startDate,
            endDate: input.endDate,
            isStartHalfDay: input.isStartHalfDay,
            startHalfSlot: input.startHalfSlot,
            isEndHalfDay: input.isEndHalfDay,
            endHalfSlot: input.endHalfSlot,
          },
          existing,
        )
      ) {
        throw conflict('Overlapping leave request already exists', ErrorCode.OVERLAPPING_LEAVE);
      }

      if (!input.skipBalanceCheck) {
        const balKey = `${input.employeeId}:${input.year}:${input.leaveCode}`;
        const bal = this.balances.get(balKey);
        const available = bal
          ? bal.opening + bal.accrued - bal.used - bal.pending - bal.lapsed
          : 0;
        if (!bal || available < input.totalDays) {
          throw conflict(
            `Available ${input.leaveCode} balance (${available}) is less than requested (${input.totalDays}).`,
            ErrorCode.INSUFFICIENT_LEAVE_BALANCE,
            { available, requested: input.totalDays },
          );
        }
        bal.pending += input.totalDays;
      }

      const created: LeaveRequestRecord = {
        id: `lr_${crypto.randomBytes(6).toString('hex')}`,
        employeeId: input.employeeId,
        leaveCode: input.leaveCode,
        startDate: input.startDate,
        endDate: input.endDate,
        isStartHalfDay: input.isStartHalfDay,
        startHalfSlot: input.startHalfSlot,
        isEndHalfDay: input.isEndHalfDay,
        endHalfSlot: input.endHalfSlot,
        totalDays: input.totalDays,
        sandwichDays: input.sandwichDays,
        reason: input.reason,
        attachmentKey: input.attachmentKey ?? null,
        status: ApprovalStatus.PENDING,
        approverId: null,
        rejectionReason: null,
        reviewedAt: null,
        cancelledAt: null,
        createdAt: new Date(),
      };
      this.requests.set(created.id, created);
      return { ...created };
    });
  }

  async reviewRequestAtomic(params: {
    requestId: string;
    decision: typeof ApprovalStatus.APPROVED | typeof ApprovalStatus.REJECTED;
    approverId: string;
    rejectionReason?: string | null;
  }): Promise<LeaveRequestRecord> {
    const req = this.requests.get(params.requestId);
    if (!req || req.status !== ApprovalStatus.PENDING) {
      throw conflict('Leave request is no longer pending');
    }

    return this.withEmployeeLock(req.employeeId, async () => {
      if (req.leaveCode !== LeaveCode.LOP) {
        const year = Number(req.startDate.slice(0, 4));
        const bal = this.balances.get(`${req.employeeId}:${year}:${req.leaveCode}`);
        if (bal) {
          bal.pending = Math.max(0, bal.pending - req.totalDays);
          if (params.decision === ApprovalStatus.APPROVED) {
            bal.used += req.totalDays;
          }
        }
      }
      req.status = params.decision;
      req.approverId = params.approverId;
      req.rejectionReason = params.rejectionReason ?? null;
      req.reviewedAt = new Date();
      return { ...req };
    });
  }

  async cancelRequestAtomic(params: { requestId: string }): Promise<LeaveRequestRecord> {
    const req = this.requests.get(params.requestId);
    if (!req || (req.status !== ApprovalStatus.PENDING && req.status !== ApprovalStatus.APPROVED)) {
      throw conflict('Only pending or approved leaves can be cancelled');
    }

    return this.withEmployeeLock(req.employeeId, async () => {
      if (req.leaveCode !== LeaveCode.LOP) {
        const year = Number(req.startDate.slice(0, 4));
        const bal = this.balances.get(`${req.employeeId}:${year}:${req.leaveCode}`);
        if (bal) {
          if (req.status === ApprovalStatus.PENDING) {
            bal.pending = Math.max(0, bal.pending - req.totalDays);
          } else {
            bal.used = Math.max(0, bal.used - req.totalDays);
          }
        }
      }
      req.status = ApprovalStatus.CANCELLED;
      req.cancelledAt = new Date();
      return { ...req };
    });
  }
}
