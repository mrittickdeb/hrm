import crypto from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import {
  ApprovalStatus,
  AttendanceStatus,
  PunchSource,
  addCalendarDays,
  parseCalendarDate,
} from '@sukhochaya/shared';
import type { ShiftPolicyInput } from './attendance.engine.js';

export interface StoredRawPunch {
  id: string;
  employeeId: string;
  punchTime: Date;
  attendanceDate: string; // attributed IST date YYYY-MM-DD
  source: PunchSource;
  clientOfflineId: string | null;
  isWithinGeofence: boolean | null;
  isMockLocation: boolean;
  isIgnoredDuplicate: boolean;
}

export interface StoredDailyAttendance {
  id: string;
  employeeId: string;
  attendanceDate: string; // YYYY-MM-DD
  shiftTemplateId: string | null;
  status: AttendanceStatus;
  firstIn: Date | null;
  lastOut: Date | null;
  grossWorkedMinutes: number;
  netWorkedMinutes: number;
  lateByMinutes: number;
  earlyExitMinutes: number;
  overtimeMinutes: number;
  isRegularized: boolean;
  isLockedForPayroll: boolean;
  remarks: string | null;
}

export interface AttendanceCorrectionRecord {
  id: string;
  employeeId: string;
  attendanceDate: string;
  requestedIn: Date | null;
  requestedOut: Date | null;
  reason: string;
  status: ApprovalStatus;
  approverId: string | null;
  rejectionReason: string | null;
  reviewedAt: Date | null;
}

export interface AttendanceStore {
  getShiftForEmployeeDate(employeeId: string, dateStr: string): Promise<ShiftPolicyInput>;
  findRawPunchByOfflineId(employeeId: string, clientOfflineId: string): Promise<StoredRawPunch | null>;
  saveRawPunch(punch: Omit<StoredRawPunch, 'id'>): Promise<StoredRawPunch>;
  listPunchesForDate(employeeId: string, dateStr: string): Promise<StoredRawPunch[]>;
  upsertDailyAttendance(
    daily: Omit<StoredDailyAttendance, 'id'>,
  ): Promise<StoredDailyAttendance>;
  getDailyAttendance(employeeId: string, dateStr: string): Promise<StoredDailyAttendance | null>;
  listDailyRange(filters: {
    allowedEmployeeIds?: string[];
    employeeId?: string;
    startDate: string;
    endDate: string;
  }): Promise<StoredDailyAttendance[]>;
  clearApprovedLeaveDays(employeeId: string, dates: string[], leaveCode: string): Promise<void>;
  isMonthLockedForPayroll(year: number, month: number): Promise<boolean>;
  lockMonthForPayroll(year: number, month: number): Promise<void>;
  createCorrection(input: {
    employeeId: string;
    attendanceDate: string;
    requestedIn: Date | null;
    requestedOut: Date | null;
    reason: string;
  }): Promise<AttendanceCorrectionRecord>;
  findCorrectionById(id: string): Promise<AttendanceCorrectionRecord | null>;
  listCorrections(allowedEmployeeIds?: string[]): Promise<AttendanceCorrectionRecord[]>;
  updateCorrection(
    id: string,
    patch: {
      status: ApprovalStatus;
      approverId: string;
      rejectionReason?: string | null;
      reviewedAt: Date;
    },
  ): Promise<AttendanceCorrectionRecord>;
}

const DEFAULT_SHIFT: ShiftPolicyInput = {
  id: 'default_gen',
  code: 'GEN',
  startTime: '09:30',
  endTime: '18:30',
  isCrossMidnight: false,
  graceLateMinutes: 15,
  graceEarlyMinutes: 10,
  minFullDayMinutes: 450,
  minHalfDayMinutes: 240,
  breakMinutes: 60,
  overtimeThresholdMins: 480,
};

export class PrismaAttendanceStore implements AttendanceStore {
  constructor(private readonly prisma: PrismaClient) {}

  async getShiftForEmployeeDate(employeeId: string, dateStr: string): Promise<ShiftPolicyInput> {
    const roster = await this.prisma.shiftRoster.findUnique({
      where: {
        employeeId_rosterDate: { employeeId, rosterDate: parseCalendarDate(dateStr) },
      },
      include: { shiftTemplate: true },
    });
    const st = roster?.shiftTemplate;
    if (st) {
      return {
        id: st.id,
        code: st.code,
        startTime: st.startTime,
        endTime: st.endTime,
        isCrossMidnight: st.isCrossMidnight,
        graceLateMinutes: st.graceLateMinutes,
        graceEarlyMinutes: st.graceEarlyMinutes,
        minFullDayMinutes: st.minFullDayMinutes,
        minHalfDayMinutes: st.minHalfDayMinutes,
        breakMinutes: st.breakMinutes,
        overtimeThresholdMins: st.overtimeThresholdMins,
      };
    }
    const gen = await this.prisma.shiftTemplate.findFirst({ where: { isActive: true } });
    if (!gen) return DEFAULT_SHIFT;
    return {
      id: gen.id,
      code: gen.code,
      startTime: gen.startTime,
      endTime: gen.endTime,
      isCrossMidnight: gen.isCrossMidnight,
      graceLateMinutes: gen.graceLateMinutes,
      graceEarlyMinutes: gen.graceEarlyMinutes,
      minFullDayMinutes: gen.minFullDayMinutes,
      minHalfDayMinutes: gen.minHalfDayMinutes,
      breakMinutes: gen.breakMinutes,
      overtimeThresholdMins: gen.overtimeThresholdMins,
    };
  }

  async findRawPunchByOfflineId(employeeId: string, clientOfflineId: string): Promise<StoredRawPunch | null> {
    const row = await this.prisma.attendanceRawPunch.findUnique({
      where: { employeeId_clientOfflineId: { employeeId, clientOfflineId } },
    });
    if (!row) return null;
    return {
      id: row.id,
      employeeId: row.employeeId,
      punchTime: row.punchTime,
      attendanceDate: row.punchTime.toISOString().slice(0, 10),
      source: row.source as PunchSource,
      clientOfflineId: row.clientOfflineId,
      isWithinGeofence: row.isWithinGeofence,
      isMockLocation: row.isMockLocation,
      isIgnoredDuplicate: row.isIgnoredDuplicate,
    };
  }

  async saveRawPunch(punch: Omit<StoredRawPunch, 'id'>): Promise<StoredRawPunch> {
    const created = await this.prisma.attendanceRawPunch.create({
      data: {
        employeeId: punch.employeeId,
        punchTime: punch.punchTime,
        source: punch.source,
        clientOfflineId: punch.clientOfflineId,
        isWithinGeofence: punch.isWithinGeofence,
        isMockLocation: punch.isMockLocation,
        isIgnoredDuplicate: punch.isIgnoredDuplicate,
      },
    });
    return {
      ...punch,
      id: created.id,
    };
  }

  async listPunchesForDate(employeeId: string, dateStr: string): Promise<StoredRawPunch[]> {
    const start = new Date(`${dateStr}T00:00:00.000Z`);
    const end = new Date(`${addCalendarDays(dateStr, 2)}T00:00:00.000Z`);
    const rows = await this.prisma.attendanceRawPunch.findMany({
      where: { employeeId, punchTime: { gte: start, lt: end } },
      orderBy: { punchTime: 'asc' },
    });
    return rows.map((r) => ({
      id: r.id,
      employeeId: r.employeeId,
      punchTime: r.punchTime,
      attendanceDate: dateStr,
      source: r.source as PunchSource,
      clientOfflineId: r.clientOfflineId,
      isWithinGeofence: r.isWithinGeofence,
      isMockLocation: r.isMockLocation,
      isIgnoredDuplicate: r.isIgnoredDuplicate,
    }));
  }

  async upsertDailyAttendance(daily: Omit<StoredDailyAttendance, 'id'>): Promise<StoredDailyAttendance> {
    const attDate = parseCalendarDate(daily.attendanceDate);
    const saved = await this.prisma.attendanceDaily.upsert({
      where: { employeeId_attendanceDate: { employeeId: daily.employeeId, attendanceDate: attDate } },
      create: {
        employeeId: daily.employeeId,
        attendanceDate: attDate,
        shiftTemplateId: daily.shiftTemplateId,
        status: daily.status,
        firstIn: daily.firstIn,
        lastOut: daily.lastOut,
        grossWorkedMinutes: daily.grossWorkedMinutes,
        netWorkedMinutes: daily.netWorkedMinutes,
        lateByMinutes: daily.lateByMinutes,
        earlyExitMinutes: daily.earlyExitMinutes,
        overtimeMinutes: daily.overtimeMinutes,
        isRegularized: daily.isRegularized,
        isLockedForPayroll: daily.isLockedForPayroll,
        remarks: daily.remarks,
      },
      update: {
        status: daily.status,
        firstIn: daily.firstIn,
        lastOut: daily.lastOut,
        grossWorkedMinutes: daily.grossWorkedMinutes,
        netWorkedMinutes: daily.netWorkedMinutes,
        lateByMinutes: daily.lateByMinutes,
        earlyExitMinutes: daily.earlyExitMinutes,
        overtimeMinutes: daily.overtimeMinutes,
        isRegularized: daily.isRegularized,
        remarks: daily.remarks,
        version: { increment: 1 },
      },
    });
    return {
      ...daily,
      id: saved.id,
    };
  }

  async getDailyAttendance(employeeId: string, dateStr: string): Promise<StoredDailyAttendance | null> {
    const row = await this.prisma.attendanceDaily.findUnique({
      where: {
        employeeId_attendanceDate: { employeeId, attendanceDate: parseCalendarDate(dateStr) },
      },
    });
    if (!row) return null;
    return {
      id: row.id,
      employeeId: row.employeeId,
      attendanceDate: row.attendanceDate.toISOString().slice(0, 10),
      shiftTemplateId: row.shiftTemplateId,
      status: row.status as AttendanceStatus,
      firstIn: row.firstIn,
      lastOut: row.lastOut,
      grossWorkedMinutes: row.grossWorkedMinutes,
      netWorkedMinutes: row.netWorkedMinutes,
      lateByMinutes: row.lateByMinutes,
      earlyExitMinutes: row.earlyExitMinutes,
      overtimeMinutes: row.overtimeMinutes,
      isRegularized: row.isRegularized,
      isLockedForPayroll: row.isLockedForPayroll,
      remarks: row.remarks,
    };
  }

  async listDailyRange(filters: {
    allowedEmployeeIds?: string[];
    employeeId?: string;
    startDate: string;
    endDate: string;
  }): Promise<StoredDailyAttendance[]> {
    const rows = await this.prisma.attendanceDaily.findMany({
      where: {
        ...(filters.allowedEmployeeIds ? { employeeId: { in: filters.allowedEmployeeIds } } : {}),
        ...(filters.employeeId ? { employeeId: filters.employeeId } : {}),
        attendanceDate: {
          gte: parseCalendarDate(filters.startDate),
          lte: parseCalendarDate(filters.endDate),
        },
      },
      orderBy: [{ attendanceDate: 'asc' }],
    });
    return rows.map((row) => ({
      id: row.id,
      employeeId: row.employeeId,
      attendanceDate: row.attendanceDate.toISOString().slice(0, 10),
      shiftTemplateId: row.shiftTemplateId,
      status: row.status as AttendanceStatus,
      firstIn: row.firstIn,
      lastOut: row.lastOut,
      grossWorkedMinutes: row.grossWorkedMinutes,
      netWorkedMinutes: row.netWorkedMinutes,
      lateByMinutes: row.lateByMinutes,
      earlyExitMinutes: row.earlyExitMinutes,
      overtimeMinutes: row.overtimeMinutes,
      isRegularized: row.isRegularized,
      isLockedForPayroll: row.isLockedForPayroll,
      remarks: row.remarks,
    }));
  }

  async clearApprovedLeaveDays(employeeId: string, dates: string[], leaveCode: string): Promise<void> {
    if (dates.length === 0) return;
    await this.prisma.attendanceDaily.deleteMany({
      where: {
        employeeId,
        attendanceDate: { in: dates.map((d) => parseCalendarDate(d)) },
        isRegularized: true,
        isLockedForPayroll: false,
        firstIn: null,
        lastOut: null,
        remarks: `Approved ${leaveCode} leave`,
      },
    });
  }

  async isMonthLockedForPayroll(year: number, month: number): Promise<boolean> {
    const run = await this.prisma.payrollRun.findUnique({ where: { year_month: { year, month } } });
    return run?.status === 'LOCKED' || run?.status === 'PAID';
  }

  async lockMonthForPayroll(year: number, month: number): Promise<void> {
    const start = parseCalendarDate(`${year}-${String(month).padStart(2, '0')}-01`);
    const nextMonth = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`;
    await this.prisma.attendanceDaily.updateMany({
      where: { attendanceDate: { gte: start, lt: parseCalendarDate(nextMonth) } },
      data: { isLockedForPayroll: true },
    });
  }

  async createCorrection(input: {
    employeeId: string;
    attendanceDate: string;
    requestedIn: Date | null;
    requestedOut: Date | null;
    reason: string;
  }): Promise<AttendanceCorrectionRecord> {
    const created = await this.prisma.attendanceCorrection.create({
      data: {
        employeeId: input.employeeId,
        attendanceDate: parseCalendarDate(input.attendanceDate),
        requestedIn: input.requestedIn,
        requestedOut: input.requestedOut,
        reason: input.reason,
      },
    });
    return {
      id: created.id,
      employeeId: created.employeeId,
      attendanceDate: created.attendanceDate.toISOString().slice(0, 10),
      requestedIn: created.requestedIn,
      requestedOut: created.requestedOut,
      reason: created.reason,
      status: created.status as ApprovalStatus,
      approverId: created.approverId,
      rejectionReason: created.rejectionReason,
      reviewedAt: created.reviewedAt,
    };
  }

  async findCorrectionById(id: string): Promise<AttendanceCorrectionRecord | null> {
    const r = await this.prisma.attendanceCorrection.findUnique({ where: { id } });
    if (!r) return null;
    return {
      id: r.id,
      employeeId: r.employeeId,
      attendanceDate: r.attendanceDate.toISOString().slice(0, 10),
      requestedIn: r.requestedIn,
      requestedOut: r.requestedOut,
      reason: r.reason,
      status: r.status as ApprovalStatus,
      approverId: r.approverId,
      rejectionReason: r.rejectionReason,
      reviewedAt: r.reviewedAt,
    };
  }

  async listCorrections(allowedEmployeeIds?: string[]): Promise<AttendanceCorrectionRecord[]> {
    const rows = await this.prisma.attendanceCorrection.findMany({
      where: allowedEmployeeIds ? { employeeId: { in: allowedEmployeeIds } } : undefined,
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({
      id: r.id,
      employeeId: r.employeeId,
      attendanceDate: r.attendanceDate.toISOString().slice(0, 10),
      requestedIn: r.requestedIn,
      requestedOut: r.requestedOut,
      reason: r.reason,
      status: r.status as ApprovalStatus,
      approverId: r.approverId,
      rejectionReason: r.rejectionReason,
      reviewedAt: r.reviewedAt,
    }));
  }

  async updateCorrection(
    id: string,
    patch: { status: ApprovalStatus; approverId: string; rejectionReason?: string | null; reviewedAt: Date },
  ): Promise<AttendanceCorrectionRecord> {
    const r = await this.prisma.attendanceCorrection.update({
      where: { id },
      data: patch,
    });
    return {
      id: r.id,
      employeeId: r.employeeId,
      attendanceDate: r.attendanceDate.toISOString().slice(0, 10),
      requestedIn: r.requestedIn,
      requestedOut: r.requestedOut,
      reason: r.reason,
      status: r.status as ApprovalStatus,
      approverId: r.approverId,
      rejectionReason: r.rejectionReason,
      reviewedAt: r.reviewedAt,
    };
  }
}

export class InMemoryAttendanceStore implements AttendanceStore {
  public readonly punches: StoredRawPunch[] = [];
  public readonly dailies = new Map<string, StoredDailyAttendance>();
  public readonly corrections = new Map<string, AttendanceCorrectionRecord>();
  public readonly lockedMonths = new Set<string>();
  public readonly shifts = new Map<string, ShiftPolicyInput>();

  async getShiftForEmployeeDate(employeeId: string, dateStr: string): Promise<ShiftPolicyInput> {
    return this.shifts.get(`${employeeId}:${dateStr}`) ?? DEFAULT_SHIFT;
  }

  async findRawPunchByOfflineId(employeeId: string, clientOfflineId: string): Promise<StoredRawPunch | null> {
    return (
      this.punches.find((p) => p.employeeId === employeeId && p.clientOfflineId === clientOfflineId) ?? null
    );
  }

  async saveRawPunch(punch: Omit<StoredRawPunch, 'id'>): Promise<StoredRawPunch> {
    const saved = { ...punch, id: `pch_${crypto.randomBytes(6).toString('hex')}` };
    this.punches.push(saved);
    return saved;
  }

  async listPunchesForDate(employeeId: string, dateStr: string): Promise<StoredRawPunch[]> {
    return this.punches
      .filter((p) => p.employeeId === employeeId && p.attendanceDate === dateStr)
      .sort((a, b) => a.punchTime.getTime() - b.punchTime.getTime());
  }

  async upsertDailyAttendance(daily: Omit<StoredDailyAttendance, 'id'>): Promise<StoredDailyAttendance> {
    const key = `${daily.employeeId}:${daily.attendanceDate}`;
    const existing = this.dailies.get(key);
    const saved: StoredDailyAttendance = {
      ...daily,
      id: existing?.id ?? `att_${crypto.randomBytes(6).toString('hex')}`,
    };
    this.dailies.set(key, saved);
    return { ...saved };
  }

  async getDailyAttendance(employeeId: string, dateStr: string): Promise<StoredDailyAttendance | null> {
    const row = this.dailies.get(`${employeeId}:${dateStr}`);
    return row ? { ...row } : null;
  }

  async listDailyRange(filters: {
    allowedEmployeeIds?: string[];
    employeeId?: string;
    startDate: string;
    endDate: string;
  }): Promise<StoredDailyAttendance[]> {
    const out: StoredDailyAttendance[] = [];
    for (const d of this.dailies.values()) {
      if (filters.allowedEmployeeIds && !filters.allowedEmployeeIds.includes(d.employeeId)) continue;
      if (filters.employeeId && d.employeeId !== filters.employeeId) continue;
      if (d.attendanceDate < filters.startDate || d.attendanceDate > filters.endDate) continue;
      out.push({ ...d });
    }
    return out.sort((a, b) => a.attendanceDate.localeCompare(b.attendanceDate));
  }

  async clearApprovedLeaveDays(employeeId: string, dates: string[], leaveCode: string): Promise<void> {
    const remark = `Approved ${leaveCode} leave`;
    for (const d of dates) {
      const key = `${employeeId}:${d}`;
      const row = this.dailies.get(key);
      if (
        row &&
        row.isRegularized &&
        !row.isLockedForPayroll &&
        !row.firstIn &&
        !row.lastOut &&
        row.remarks === remark
      ) {
        this.dailies.delete(key);
      }
    }
  }

  async isMonthLockedForPayroll(year: number, month: number): Promise<boolean> {
    return this.lockedMonths.has(`${year}-${month}`);
  }

  async lockMonthForPayroll(year: number, month: number): Promise<void> {
    this.lockedMonths.add(`${year}-${month}`);
    const prefix = `${year}-${String(month).padStart(2, '0')}-`;
    for (const d of this.dailies.values()) {
      if (d.attendanceDate.startsWith(prefix)) {
        d.isLockedForPayroll = true;
      }
    }
  }

  async createCorrection(input: {
    employeeId: string;
    attendanceDate: string;
    requestedIn: Date | null;
    requestedOut: Date | null;
    reason: string;
  }): Promise<AttendanceCorrectionRecord> {
    const rec: AttendanceCorrectionRecord = {
      ...input,
      id: `cor_${crypto.randomBytes(6).toString('hex')}`,
      status: ApprovalStatus.PENDING,
      approverId: null,
      rejectionReason: null,
      reviewedAt: null,
    };
    this.corrections.set(rec.id, rec);
    return { ...rec };
  }

  async findCorrectionById(id: string): Promise<AttendanceCorrectionRecord | null> {
    const rec = this.corrections.get(id);
    return rec ? { ...rec } : null;
  }

  async listCorrections(allowedEmployeeIds?: string[]): Promise<AttendanceCorrectionRecord[]> {
    return Array.from(this.corrections.values()).filter(
      (c) => !allowedEmployeeIds || allowedEmployeeIds.includes(c.employeeId),
    );
  }

  async updateCorrection(
    id: string,
    patch: { status: ApprovalStatus; approverId: string; rejectionReason?: string | null; reviewedAt: Date },
  ): Promise<AttendanceCorrectionRecord> {
    const existing = this.corrections.get(id)!;
    const updated = { ...existing, ...patch, rejectionReason: patch.rejectionReason ?? null };
    this.corrections.set(id, updated);
    return { ...updated };
  }
}
