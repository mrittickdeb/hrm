import type { FastifyInstance } from 'fastify';
import {
  ApprovalStatus,
  AttendanceStatus,
  CalendarDateSchema,
  ErrorCode,
  MobilePunchSchema,
  PunchSource,
  ReviewDecisionSchema,
  Role,
  addCalendarDays,
  toIstDateString,
} from '@sukhochaya/shared';
import { z } from 'zod';
import { assertCanAccessEmployee, requireRoles } from '../../plugins/auth.js';
import type { IdempotencyStore } from '../../plugins/idempotency.js';
import { withIdempotency } from '../../plugins/idempotency.js';
import type { AuditStore } from '../audit/audit.store.js';
import type { EmployeeStore } from '../employees/employees.store.js';
import {
  attributePunchToShiftDate,
  computeDailyAttendance,
  evaluateGeofence,
} from './attendance.engine.js';
import type { AttendanceStore } from './attendance.store.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../../utils/errors.js';

const ManualAttendanceSchema = z.object({
  employeeId: z.string().min(1),
  attendanceDate: CalendarDateSchema,
  status: z.enum([
    AttendanceStatus.PRESENT,
    AttendanceStatus.LATE,
    AttendanceStatus.HALF_DAY,
    AttendanceStatus.ABSENT,
    AttendanceStatus.ON_LEAVE,
    AttendanceStatus.HOLIDAY,
    AttendanceStatus.WEEKLY_OFF,
  ]),
  firstInIso: z.string().datetime({ offset: true }).nullable().optional(),
  lastOutIso: z.string().datetime({ offset: true }).nullable().optional(),
  remarks: z.string().trim().min(3).max(300),
});

const CorrectionRequestSchema = z.object({
  attendanceDate: CalendarDateSchema,
  requestedInIso: z.string().datetime({ offset: true }).nullable().optional(),
  requestedOutIso: z.string().datetime({ offset: true }).nullable().optional(),
  reason: z.string().trim().min(5).max(400),
});

const OfflineSyncSchema = z.object({
  punches: z.array(MobilePunchSchema).min(1).max(50),
});

export function registerAttendanceRoutes(
  app: FastifyInstance,
  deps: {
    attendanceStore: AttendanceStore;
    employeeStore: EmployeeStore;
    auditStore: AuditStore;
    idempotencyStore: IdempotencyStore;
    authenticate: (req: any, reply: any) => Promise<void>;
  },
) {
  const { attendanceStore, employeeStore, auditStore, idempotencyStore, authenticate } = deps;

  async function processSingleMobilePunch(
    employeeId: string,
    payload: z.infer<typeof MobilePunchSchema>,
  ) {
    if (payload.isMockLocation) {
      throw new AppError(
        422,
        ErrorCode.MOCK_LOCATION_DETECTED,
        'Mock GPS location detected. Disable mock location apps to check in.',
      );
    }

    const existing = await attendanceStore.findRawPunchByOfflineId(employeeId, payload.clientOfflineId);
    if (existing) {
      const daily = await attendanceStore.getDailyAttendance(employeeId, existing.attendanceDate);
      return { deduplicated: true, punch: existing, daily };
    }

    const emp = await employeeStore.findById(employeeId);
    if (!emp || !emp.allowMobilePunch) {
      throw forbidden('Mobile punch is not enabled for your profile');
    }

    const punchTimeUtc = new Date(payload.punchTimeIso);
    const istDate = toIstDateString(punchTimeUtc);
    const prevDate = addCalendarDays(istDate, -1);
    const prevShift = await attendanceStore.getShiftForEmployeeDate(employeeId, prevDate);
    const attendanceDate = attributePunchToShiftDate({
      punchTimeUtc,
      previousDayShift: prevShift,
    });

    const year = Number(attendanceDate.slice(0, 4));
    const month = Number(attendanceDate.slice(5, 7));
    if (await attendanceStore.isMonthLockedForPayroll(year, month)) {
      throw conflict(
        `Attendance for ${attendanceDate.slice(0, 7)} is locked for payroll.`,
        ErrorCode.PAYROLL_PERIOD_LOCKED,
      );
    }

    const location = await employeeStore.getLocationMeta(emp.locationId);
    let isWithinGeofence: boolean | null = null;
    if (location) {
      const geo = evaluateGeofence({
        userLat: payload.latitude,
        userLng: payload.longitude,
        gpsAccuracyMeters: payload.gpsAccuracyMeters,
        locationLat: location.latitude,
        locationLng: location.longitude,
        geofenceRadiusMeters: location.geofenceRadius,
      });
      isWithinGeofence = geo.isWithinGeofence;
    }

    const savedPunch = await attendanceStore.saveRawPunch({
      employeeId,
      punchTime: punchTimeUtc,
      attendanceDate,
      source: PunchSource.MOBILE_GPS,
      clientOfflineId: payload.clientOfflineId,
      isWithinGeofence,
      isMockLocation: false,
      isIgnoredDuplicate: false,
    });

    const allDayPunches = await attendanceStore.listPunchesForDate(employeeId, attendanceDate);
    const shift = await attendanceStore.getShiftForEmployeeDate(employeeId, attendanceDate);
    const computed = computeDailyAttendance({
      attendanceDate,
      punches: allDayPunches,
      shift,
      isOvertimeEligible: emp.isOvertimeEligible,
      nowUtc: punchTimeUtc,
    });

    const daily = await attendanceStore.upsertDailyAttendance({
      employeeId,
      attendanceDate,
      shiftTemplateId: shift.id,
      status: computed.status,
      firstIn: computed.firstIn,
      lastOut: computed.lastOut,
      grossWorkedMinutes: computed.grossWorkedMinutes,
      netWorkedMinutes: computed.netWorkedMinutes,
      lateByMinutes: computed.lateByMinutes,
      earlyExitMinutes: computed.earlyExitMinutes,
      overtimeMinutes: computed.overtimeMinutes,
      isRegularized: false,
      isLockedForPayroll: false,
      remarks: isWithinGeofence === false ? 'Flagged: Punched outside geofence' : null,
    });

    return { deduplicated: false, punch: savedPunch, daily };
  }

  app.post(
    '/attendance/punch',
    { preHandler: [authenticate, withIdempotency(idempotencyStore)] },
    async (request, reply) => {
      const employeeId = request.authUser!.employeeId;
      if (!employeeId) throw forbidden('User has no linked employee profile');

      const parsed = MobilePunchSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid punch payload', { issues: parsed.error.flatten() });
      }
      const data = await processSingleMobilePunch(employeeId, parsed.data);
      return reply.code(201).send({ success: true, data, requestId: request.requestId });
    },
  );

  app.post('/attendance/offline-sync', { preHandler: [authenticate] }, async (request, reply) => {
    const employeeId = request.authUser!.employeeId;
    if (!employeeId) throw forbidden('User has no linked employee profile');

    const parsed = OfflineSyncSchema.safeParse(request.body);
    if (!parsed.success) {
      throw badRequest('Invalid offline sync payload', { issues: parsed.error.flatten() });
    }

    const results: Array<{ clientOfflineId: string; status: 'SYNCED' | 'FAILED'; error?: string }> = [];
    for (const p of parsed.data.punches) {
      try {
        await processSingleMobilePunch(employeeId, p);
        results.push({ clientOfflineId: p.clientOfflineId, status: 'SYNCED' });
      } catch (err: any) {
        results.push({
          clientOfflineId: p.clientOfflineId,
          status: 'FAILED',
          error: err?.message ?? 'Sync failed',
        });
      }
    }
    return reply.send({ success: true, data: { results }, requestId: request.requestId });
  });

  app.get('/attendance/daily', { preHandler: [authenticate] }, async (request, reply) => {
    const q = request.query as { employeeId?: string; startDate?: string; endDate?: string };
    const startDate = q.startDate ?? `${toIstDateString(new Date()).slice(0, 7)}-01`;
    const endDate = q.endDate ?? toIstDateString(new Date());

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

    const [rows, employees] = await Promise.all([
      attendanceStore.listDailyRange({
        allowedEmployeeIds,
        employeeId: q.employeeId,
        startDate,
        endDate,
      }),
      employeeStore.list({ allowedEmployeeIds }),
    ]);

    const empMap = new Map(employees.map((e) => [e.id, e]));
    const enriched = rows.map((r) => {
      const emp = empMap.get(r.employeeId);
      return {
        ...r,
        employeeName: emp ? `${emp.firstName} ${emp.lastName}` : null,
        employeeCode: emp?.employeeCode ?? null,
      };
    });

    return reply.send({ success: true, data: enriched, requestId: request.requestId });
  });

  app.get('/attendance/punches', { preHandler: [authenticate] }, async (request, reply) => {
    const q = request.query as { employeeId?: string; date?: string };
    const targetEmpId = q.employeeId ?? request.authUser!.employeeId;
    if (!targetEmpId) throw forbidden('User has no linked employee profile');
    assertCanAccessEmployee(request.accessScope, targetEmpId);

    const dateStr = q.date ?? toIstDateString(new Date());
    const raw = await attendanceStore.listPunchesForDate(targetEmpId, dateStr);
    const filtered = raw.filter((p) => toIstDateString(p.punchTime) === dateStr);
    return reply.send({ success: true, data: filtered, requestId: request.requestId });
  });

  app.post(
    '/attendance/manual',
    { preHandler: [authenticate, requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const parsed = ManualAttendanceSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid manual attendance entry', { issues: parsed.error.flatten() });
      }
      const { employeeId, attendanceDate, status, firstInIso, lastOutIso, remarks } = parsed.data;
      const year = Number(attendanceDate.slice(0, 4));
      const month = Number(attendanceDate.slice(5, 7));

      if (await attendanceStore.isMonthLockedForPayroll(year, month)) {
        throw conflict(
          `Cannot modify attendance for ${attendanceDate.slice(0, 7)} because payroll is locked.`,
          ErrorCode.PAYROLL_PERIOD_LOCKED,
        );
      }

      const emp = await employeeStore.findById(employeeId);
      if (!emp) throw notFound('Employee not found');
      if (request.authUser!.role === Role.HR_ADMIN) {
        if (emp.id === request.authUser!.employeeId) {
          throw forbidden('HR Admin cannot manually override their own attendance');
        }
        if (emp.role === Role.SUPER_ADMIN) {
          throw forbidden('HR Admin cannot override Super Admin attendance');
        }
      }

      const shift = await attendanceStore.getShiftForEmployeeDate(employeeId, attendanceDate);
      const firstIn = firstInIso ? new Date(firstInIso) : null;
      const lastOut = lastOutIso ? new Date(lastOutIso) : null;
      const gross = firstIn && lastOut ? Math.max(0, Math.round((lastOut.getTime() - firstIn.getTime()) / 60_000)) : 0;

      const saved = await attendanceStore.upsertDailyAttendance({
        employeeId,
        attendanceDate,
        shiftTemplateId: shift.id,
        status,
        firstIn,
        lastOut,
        grossWorkedMinutes: gross,
        netWorkedMinutes: gross,
        lateByMinutes: 0,
        earlyExitMinutes: 0,
        overtimeMinutes: 0,
        isRegularized: true,
        isLockedForPayroll: false,
        remarks,
      });

      await auditStore.record({
        actorUserId: request.authUser!.userId,
        action: 'MANUAL_ATTENDANCE_OVERRIDE',
        entityType: 'AttendanceDaily',
        entityId: saved.id,
        afterJson: saved,
        ipAddress: request.ip,
      });

      return reply.send({ success: true, data: saved, requestId: request.requestId });
    },
  );

  app.get('/attendance/corrections', { preHandler: [authenticate] }, async (request, reply) => {
    const scope = request.accessScope!;
    const allowedEmployeeIds =
      scope.level === 'SELF'
        ? [scope.employeeId]
        : scope.level === 'TEAM'
          ? scope.employeeIds
          : undefined;
    const [rows, employees] = await Promise.all([
      attendanceStore.listCorrections(allowedEmployeeIds),
      employeeStore.list({ allowedEmployeeIds }),
    ]);
    const empMap = new Map(employees.map((e) => [e.id, e]));
    const enriched = rows.map((r) => {
      const emp = empMap.get(r.employeeId);
      return {
        ...r,
        employeeName: emp ? `${emp.firstName} ${emp.lastName}` : null,
        employeeCode: emp?.employeeCode ?? null,
      };
    });
    return reply.send({ success: true, data: enriched, requestId: request.requestId });
  });

  app.post('/attendance/corrections', { preHandler: [authenticate] }, async (request, reply) => {
    const employeeId = request.authUser!.employeeId;
    if (!employeeId) throw forbidden('User has no linked employee profile');

    const parsed = CorrectionRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      throw badRequest('Invalid correction request', { issues: parsed.error.flatten() });
    }
    const { attendanceDate, requestedInIso, requestedOutIso, reason } = parsed.data;
    const todayIst = toIstDateString(new Date());
    if (attendanceDate > todayIst) {
      throw badRequest('Attendance correction can only be requested for past or current dates, not future dates');
    }
    const year = Number(attendanceDate.slice(0, 4));
    const month = Number(attendanceDate.slice(5, 7));
    if (await attendanceStore.isMonthLockedForPayroll(year, month)) {
      throw conflict('Cannot request correction for a locked payroll month', ErrorCode.PAYROLL_PERIOD_LOCKED);
    }

    const created = await attendanceStore.createCorrection({
      employeeId,
      attendanceDate,
      requestedIn: requestedInIso ? new Date(requestedInIso) : null,
      requestedOut: requestedOutIso ? new Date(requestedOutIso) : null,
      reason,
    });
    return reply.code(201).send({ success: true, data: created, requestId: request.requestId });
  });

  app.patch(
    '/attendance/corrections/:id/review',
    { preHandler: [authenticate, requireRoles(Role.MANAGER, Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = ReviewDecisionSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid review payload', { issues: parsed.error.flatten() });
      }

      const corr = await attendanceStore.findCorrectionById(id);
      if (!corr) throw notFound('Correction request not found');
      assertCanAccessEmployee(request.accessScope, corr.employeeId);

      if (
        corr.employeeId === request.authUser!.employeeId &&
        (request.authUser!.role === Role.MANAGER || request.authUser!.role === Role.HR_ADMIN)
      ) {
        throw forbidden('You cannot approve or reject your own attendance correction');
      }

      if (corr.status !== ApprovalStatus.PENDING) {
        throw conflict('Correction request has already been reviewed');
      }

      const year = Number(corr.attendanceDate.slice(0, 4));
      const month = Number(corr.attendanceDate.slice(5, 7));
      if (await attendanceStore.isMonthLockedForPayroll(year, month)) {
        throw conflict('Payroll period is locked for this date', ErrorCode.PAYROLL_PERIOD_LOCKED);
      }

      const updated = await attendanceStore.updateCorrection(id, {
        status: parsed.data.decision,
        approverId: request.authUser!.userId,
        rejectionReason: parsed.data.rejectionReason ?? null,
        reviewedAt: new Date(),
      });

      if (parsed.data.decision === ApprovalStatus.APPROVED) {
        const emp = await employeeStore.findById(corr.employeeId);
        const shift = await attendanceStore.getShiftForEmployeeDate(corr.employeeId, corr.attendanceDate);
        const punches = [
          ...(corr.requestedIn ? [{ id: 'cor_in', punchTime: corr.requestedIn }] : []),
          ...(corr.requestedOut ? [{ id: 'cor_out', punchTime: corr.requestedOut }] : []),
        ];
        const computed = computeDailyAttendance({
          attendanceDate: corr.attendanceDate,
          punches,
          shift,
          isOvertimeEligible: emp?.isOvertimeEligible ?? false,
        });
        await attendanceStore.upsertDailyAttendance({
          employeeId: corr.employeeId,
          attendanceDate: corr.attendanceDate,
          shiftTemplateId: shift.id,
          status: computed.status,
          firstIn: computed.firstIn,
          lastOut: computed.lastOut,
          grossWorkedMinutes: computed.grossWorkedMinutes,
          netWorkedMinutes: computed.netWorkedMinutes,
          lateByMinutes: computed.lateByMinutes,
          earlyExitMinutes: computed.earlyExitMinutes,
          overtimeMinutes: computed.overtimeMinutes,
          isRegularized: true,
          isLockedForPayroll: false,
          remarks: `Regularized: ${corr.reason}`,
        });
      }

      return reply.send({ success: true, data: updated, requestId: request.requestId });
    },
  );
}
