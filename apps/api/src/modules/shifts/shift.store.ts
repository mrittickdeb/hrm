import crypto from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { ApprovalStatus, parseCalendarDate } from '@sukhochaya/shared';

export interface ShiftTemplateRecord {
  id: string;
  name: string;
  code: string;
  startTime: string;
  endTime: string;
  isCrossMidnight: boolean;
  graceLateMinutes: number;
  graceEarlyMinutes: number;
  minFullDayMinutes: number;
  minHalfDayMinutes: number;
  breakMinutes: number;
  overtimeThresholdMins: number;
  isActive: boolean;
}

export interface ShiftRosterRecord {
  id: string;
  employeeId: string;
  shiftTemplateId: string | null;
  rosterDate: string;
  isWeeklyOff: boolean;
  assignedById: string;
}

export interface ShiftSwapRecord {
  id: string;
  requesterId: string;
  targetEmployeeId: string;
  rosterDate: string;
  reason: string;
  status: ApprovalStatus;
  reviewerId: string | null;
  reviewedAt: Date | null;
}

export interface ShiftStore {
  listTemplates(): Promise<ShiftTemplateRecord[]>;
  createTemplate(input: Omit<ShiftTemplateRecord, 'id' | 'isActive'>): Promise<ShiftTemplateRecord>;
  listRoster(filters: {
    allowedEmployeeIds?: string[];
    startDate: string;
    endDate: string;
  }): Promise<ShiftRosterRecord[]>;
  upsertRosterBatch(items: Array<Omit<ShiftRosterRecord, 'id'>>): Promise<number>;
  createSwapRequest(input: {
    requesterId: string;
    targetEmployeeId: string;
    rosterDate: string;
    reason: string;
  }): Promise<ShiftSwapRecord>;
  listSwapRequests(allowedEmployeeIds?: string[]): Promise<ShiftSwapRecord[]>;
  findSwapById(id: string): Promise<ShiftSwapRecord | null>;
  reviewSwapAtomic(params: {
    swapId: string;
    decision: typeof ApprovalStatus.APPROVED | typeof ApprovalStatus.REJECTED;
    reviewerId: string;
  }): Promise<ShiftSwapRecord>;
}

export class PrismaShiftStore implements ShiftStore {
  constructor(private readonly prisma: PrismaClient) {}

  async listTemplates(): Promise<ShiftTemplateRecord[]> {
    const rows = await this.prisma.shiftTemplate.findMany({
      where: { isActive: true },
      orderBy: { startTime: 'asc' },
    });
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      code: r.code,
      startTime: r.startTime,
      endTime: r.endTime,
      isCrossMidnight: r.isCrossMidnight,
      graceLateMinutes: r.graceLateMinutes,
      graceEarlyMinutes: r.graceEarlyMinutes,
      minFullDayMinutes: r.minFullDayMinutes,
      minHalfDayMinutes: r.minHalfDayMinutes,
      breakMinutes: r.breakMinutes,
      overtimeThresholdMins: r.overtimeThresholdMins,
      isActive: r.isActive,
    }));
  }

  async createTemplate(
    input: Omit<ShiftTemplateRecord, 'id' | 'isActive'>,
  ): Promise<ShiftTemplateRecord> {
    const r = await this.prisma.shiftTemplate.create({ data: input });
    return { ...input, id: r.id, isActive: r.isActive };
  }

  async listRoster(filters: {
    allowedEmployeeIds?: string[];
    startDate: string;
    endDate: string;
  }): Promise<ShiftRosterRecord[]> {
    const rows = await this.prisma.shiftRoster.findMany({
      where: {
        ...(filters.allowedEmployeeIds ? { employeeId: { in: filters.allowedEmployeeIds } } : {}),
        rosterDate: {
          gte: parseCalendarDate(filters.startDate),
          lte: parseCalendarDate(filters.endDate),
        },
      },
      orderBy: [{ rosterDate: 'asc' }],
    });
    return rows.map((r) => ({
      id: r.id,
      employeeId: r.employeeId,
      shiftTemplateId: r.shiftTemplateId,
      rosterDate: r.rosterDate.toISOString().slice(0, 10),
      isWeeklyOff: r.isWeeklyOff,
      assignedById: r.assignedById,
    }));
  }

  async upsertRosterBatch(items: Array<Omit<ShiftRosterRecord, 'id'>>): Promise<number> {
    await this.prisma.$transaction(
      items.map((item) =>
        this.prisma.shiftRoster.upsert({
          where: {
            employeeId_rosterDate: {
              employeeId: item.employeeId,
              rosterDate: parseCalendarDate(item.rosterDate),
            },
          },
          create: {
            employeeId: item.employeeId,
            shiftTemplateId: item.shiftTemplateId,
            rosterDate: parseCalendarDate(item.rosterDate),
            isWeeklyOff: item.isWeeklyOff,
            assignedById: item.assignedById,
          },
          update: {
            shiftTemplateId: item.shiftTemplateId,
            isWeeklyOff: item.isWeeklyOff,
            assignedById: item.assignedById,
          },
        }),
      ),
    );
    return items.length;
  }

  async createSwapRequest(input: {
    requesterId: string;
    targetEmployeeId: string;
    rosterDate: string;
    reason: string;
  }): Promise<ShiftSwapRecord> {
    const r = await this.prisma.shiftSwapRequest.create({
      data: {
        requesterId: input.requesterId,
        targetEmployeeId: input.targetEmployeeId,
        rosterDate: parseCalendarDate(input.rosterDate),
        reason: input.reason,
      },
    });
    return {
      id: r.id,
      requesterId: r.requesterId,
      targetEmployeeId: r.targetEmployeeId,
      rosterDate: r.rosterDate.toISOString().slice(0, 10),
      reason: r.reason,
      status: r.status as ApprovalStatus,
      reviewerId: r.reviewerId,
      reviewedAt: r.reviewedAt,
    };
  }

  async listSwapRequests(allowedEmployeeIds?: string[]): Promise<ShiftSwapRecord[]> {
    const rows = await this.prisma.shiftSwapRequest.findMany({
      where: allowedEmployeeIds
        ? {
            OR: [
              { requesterId: { in: allowedEmployeeIds } },
              { targetEmployeeId: { in: allowedEmployeeIds } },
            ],
          }
        : undefined,
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({
      id: r.id,
      requesterId: r.requesterId,
      targetEmployeeId: r.targetEmployeeId,
      rosterDate: r.rosterDate.toISOString().slice(0, 10),
      reason: r.reason,
      status: r.status as ApprovalStatus,
      reviewerId: r.reviewerId,
      reviewedAt: r.reviewedAt,
    }));
  }

  async findSwapById(id: string): Promise<ShiftSwapRecord | null> {
    const r = await this.prisma.shiftSwapRequest.findUnique({ where: { id } });
    if (!r) return null;
    return {
      id: r.id,
      requesterId: r.requesterId,
      targetEmployeeId: r.targetEmployeeId,
      rosterDate: r.rosterDate.toISOString().slice(0, 10),
      reason: r.reason,
      status: r.status as ApprovalStatus,
      reviewerId: r.reviewerId,
      reviewedAt: r.reviewedAt,
    };
  }

  async reviewSwapAtomic(params: {
    swapId: string;
    decision: typeof ApprovalStatus.APPROVED | typeof ApprovalStatus.REJECTED;
    reviewerId: string;
  }): Promise<ShiftSwapRecord> {
    const res = await this.prisma.$transaction(async (tx) => {
      const swap = await tx.shiftSwapRequest.findUnique({ where: { id: params.swapId } });
      if (!swap || swap.status !== 'PENDING') throw new Error('SWAP_NOT_PENDING');

      if (params.decision === ApprovalStatus.APPROVED) {
        const reqRoster = await tx.shiftRoster.findUnique({
          where: {
            employeeId_rosterDate: { employeeId: swap.requesterId, rosterDate: swap.rosterDate },
          },
        });
        const tgtRoster = await tx.shiftRoster.findUnique({
          where: {
            employeeId_rosterDate: { employeeId: swap.targetEmployeeId, rosterDate: swap.rosterDate },
          },
        });

        if (reqRoster && tgtRoster) {
          await tx.shiftRoster.update({
            where: { id: reqRoster.id },
            data: {
              shiftTemplateId: tgtRoster.shiftTemplateId,
              isWeeklyOff: tgtRoster.isWeeklyOff,
              assignedById: params.reviewerId,
            },
          });
          await tx.shiftRoster.update({
            where: { id: tgtRoster.id },
            data: {
              shiftTemplateId: reqRoster.shiftTemplateId,
              isWeeklyOff: reqRoster.isWeeklyOff,
              assignedById: params.reviewerId,
            },
          });
        }
      }

      return tx.shiftSwapRequest.update({
        where: { id: params.swapId },
        data: { status: params.decision, reviewerId: params.reviewerId, reviewedAt: new Date() },
      });
    });

    return {
      id: res.id,
      requesterId: res.requesterId,
      targetEmployeeId: res.targetEmployeeId,
      rosterDate: res.rosterDate.toISOString().slice(0, 10),
      reason: res.reason,
      status: res.status as ApprovalStatus,
      reviewerId: res.reviewerId,
      reviewedAt: res.reviewedAt,
    };
  }
}

export class InMemoryShiftStore implements ShiftStore {
  public readonly templates = new Map<string, ShiftTemplateRecord>();
  public readonly rosters = new Map<string, ShiftRosterRecord>();
  public readonly swaps = new Map<string, ShiftSwapRecord>();

  async listTemplates(): Promise<ShiftTemplateRecord[]> {
    return Array.from(this.templates.values()).filter((t) => t.isActive);
  }

  async createTemplate(
    input: Omit<ShiftTemplateRecord, 'id' | 'isActive'>,
  ): Promise<ShiftTemplateRecord> {
    const rec: ShiftTemplateRecord = {
      ...input,
      id: `sh_${crypto.randomBytes(6).toString('hex')}`,
      isActive: true,
    };
    this.templates.set(rec.id, rec);
    return { ...rec };
  }

  async listRoster(filters: {
    allowedEmployeeIds?: string[];
    startDate: string;
    endDate: string;
  }): Promise<ShiftRosterRecord[]> {
    return Array.from(this.rosters.values())
      .filter((r) => {
        if (filters.allowedEmployeeIds && !filters.allowedEmployeeIds.includes(r.employeeId)) return false;
        if (r.rosterDate < filters.startDate || r.rosterDate > filters.endDate) return false;
        return true;
      })
      .sort((a, b) => a.rosterDate.localeCompare(b.rosterDate));
  }

  async upsertRosterBatch(items: Array<Omit<ShiftRosterRecord, 'id'>>): Promise<number> {
    for (const item of items) {
      const key = `${item.employeeId}:${item.rosterDate}`;
      const existing = this.rosters.get(key);
      this.rosters.set(key, {
        ...item,
        id: existing?.id ?? `ros_${crypto.randomBytes(6).toString('hex')}`,
      });
    }
    return items.length;
  }

  async createSwapRequest(input: {
    requesterId: string;
    targetEmployeeId: string;
    rosterDate: string;
    reason: string;
  }): Promise<ShiftSwapRecord> {
    const rec: ShiftSwapRecord = {
      ...input,
      id: `swp_${crypto.randomBytes(6).toString('hex')}`,
      status: ApprovalStatus.PENDING,
      reviewerId: null,
      reviewedAt: null,
    };
    this.swaps.set(rec.id, rec);
    return { ...rec };
  }

  async listSwapRequests(allowedEmployeeIds?: string[]): Promise<ShiftSwapRecord[]> {
    return Array.from(this.swaps.values()).filter(
      (s) =>
        !allowedEmployeeIds ||
        allowedEmployeeIds.includes(s.requesterId) ||
        allowedEmployeeIds.includes(s.targetEmployeeId),
    );
  }

  async findSwapById(id: string): Promise<ShiftSwapRecord | null> {
    const r = this.swaps.get(id);
    return r ? { ...r } : null;
  }

  async reviewSwapAtomic(params: {
    swapId: string;
    decision: typeof ApprovalStatus.APPROVED | typeof ApprovalStatus.REJECTED;
    reviewerId: string;
  }): Promise<ShiftSwapRecord> {
    const swap = this.swaps.get(params.swapId)!;
    if (params.decision === ApprovalStatus.APPROVED) {
      const keyReq = `${swap.requesterId}:${swap.rosterDate}`;
      const keyTgt = `${swap.targetEmployeeId}:${swap.rosterDate}`;
      const reqRoster = this.rosters.get(keyReq);
      const tgtRoster = this.rosters.get(keyTgt);
      if (reqRoster && tgtRoster) {
        const tmpShift = reqRoster.shiftTemplateId;
        const tmpOff = reqRoster.isWeeklyOff;
        reqRoster.shiftTemplateId = tgtRoster.shiftTemplateId;
        reqRoster.isWeeklyOff = tgtRoster.isWeeklyOff;
        tgtRoster.shiftTemplateId = tmpShift;
        tgtRoster.isWeeklyOff = tmpOff;
      }
    }
    swap.status = params.decision;
    swap.reviewerId = params.reviewerId;
    swap.reviewedAt = new Date();
    return { ...swap };
  }
}
