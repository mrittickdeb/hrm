import type { FastifyInstance } from 'fastify';
import {
  ApprovalStatus,
  AttendanceStatus,
  ErrorCode,
  HolidayCreateSchema,
  LeaveCode,
  LeavePreviewSchema,
  LeaveRequestCreateSchema,
  ReviewDecisionSchema,
  Role,
} from '@sukhochaya/shared';
import { assertCanAccessEmployee, requireRoles } from '../../plugins/auth.js';
import type { IdempotencyStore } from '../../plugins/idempotency.js';
import { withIdempotency } from '../../plugins/idempotency.js';
import type { AuditStore } from '../audit/audit.store.js';
import type { AttendanceStore } from '../attendance/attendance.store.js';
import type { EmployeeStore } from '../employees/employees.store.js';
import {
  calculateLeaveDaysBreakdown,
  enumerateCalendarDates,
  getWeekdayUtc,
} from './leave.engine.js';
import type { LeaveStore } from './leave.store.js';
import { badRequest, conflict, forbidden, notFound } from '../../utils/errors.js';

export function registerLeaveRoutes(
  app: FastifyInstance,
  deps: {
    leaveStore: LeaveStore;
    employeeStore: EmployeeStore;
    attendanceStore: AttendanceStore;
    auditStore: AuditStore;
    idempotencyStore: IdempotencyStore;
    authenticate: (req: any, reply: any) => Promise<void>;
  },
) {
  const { leaveStore, employeeStore, attendanceStore, auditStore, idempotencyStore, authenticate } =
    deps;

  async function buildOffDaySets(employeeId: string, startDate: string, endDate: string) {
    const emp = await employeeStore.findById(employeeId);
    const year = Number(startDate.slice(0, 4));
    const holidays = await leaveStore.listHolidays(year, emp?.locationId);
    const holidayDates = new Set(holidays.filter((h) => !h.isOptional).map((h) => h.date));

    // Default Sunday (0) as Weekly Off unless overridden
    const weeklyOffDates = new Set<string>();
    for (const d of enumerateCalendarDates(startDate, endDate)) {
      if (getWeekdayUtc(d) === 0) weeklyOffDates.add(d);
    }
    return { emp, holidayDates, weeklyOffDates };
  }

  app.get('/leaves/balances', { preHandler: [authenticate] }, async (request, reply) => {
    const q = request.query as { employeeId?: string; year?: string };
    const targetEmpId = q.employeeId ?? request.authUser!.employeeId;
    if (!targetEmpId) throw forbidden('User has no linked employee profile');
    assertCanAccessEmployee(request.accessScope, targetEmpId);

    const year = q.year ? Number(q.year) : new Date().getUTCFullYear();
    const balances = await leaveStore.listBalances(targetEmpId, year);
    const formatted = balances.map((b) => ({
      ...b,
      available: b.opening + b.accrued - b.used - b.pending - b.lapsed,
    }));
    return reply.send({ success: true, data: formatted, requestId: request.requestId });
  });

  app.post('/leaves/preview', { preHandler: [authenticate] }, async (request, reply) => {
    const employeeId = request.authUser!.employeeId;
    if (!employeeId) throw forbidden('User has no linked employee profile');

    const parsed = LeavePreviewSchema.safeParse(request.body);
    if (!parsed.success) {
      throw badRequest('Invalid leave preview payload', { issues: parsed.error.flatten() });
    }
    const { leaveCode, startDate, endDate, isStartHalfDay, isEndHalfDay } = parsed.data;
    if (endDate < startDate) {
      throw badRequest('endDate must be on or after startDate');
    }

    const policy = await leaveStore.getPolicy(leaveCode);
    const { holidayDates, weeklyOffDates } = await buildOffDaySets(employeeId, startDate, endDate);
    const breakdown = calculateLeaveDaysBreakdown({
      startDate,
      endDate,
      isStartHalfDay,
      isEndHalfDay,
      applySandwichRule: policy.applySandwichRule,
      holidayDates,
      weeklyOffDates,
    });

    const year = Number(startDate.slice(0, 4));
    const balances = await leaveStore.listBalances(employeeId, year);
    const bal = balances.find((b) => b.leaveCode === leaveCode);
    const available = bal
      ? bal.opening + bal.accrued - bal.used - bal.pending - bal.lapsed
      : 0;

    return reply.send({
      success: true,
      data: {
        ...breakdown,
        leaveCode,
        availableBalance: leaveCode === LeaveCode.LOP ? null : available,
        remainingAfterApproval:
          leaveCode === LeaveCode.LOP ? null : available - breakdown.totalDays,
      },
      requestId: request.requestId,
    });
  });

  app.post(
    '/leaves/requests',
    { preHandler: [authenticate, withIdempotency(idempotencyStore)] },
    async (request, reply) => {
      const employeeId = request.authUser!.employeeId;
      if (!employeeId) throw forbidden('User has no linked employee profile');

      const parsed = LeaveRequestCreateSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid leave request payload', { issues: parsed.error.flatten() });
      }
      const data = parsed.data;
      const year = Number(data.startDate.slice(0, 4));
      const month = Number(data.startDate.slice(5, 7));

      if (await attendanceStore.isMonthLockedForPayroll(year, month)) {
        throw conflict(
          'Cannot apply leave in a locked payroll period',
          ErrorCode.PAYROLL_PERIOD_LOCKED,
        );
      }

      const policy = await leaveStore.getPolicy(data.leaveCode);
      if ((data.isStartHalfDay || data.isEndHalfDay) && !policy.allowHalfDay) {
        throw badRequest(`Half-day leave is not allowed for ${data.leaveCode}`);
      }

      const { holidayDates, weeklyOffDates } = await buildOffDaySets(
        employeeId,
        data.startDate,
        data.endDate,
      );
      const breakdown = calculateLeaveDaysBreakdown({
        startDate: data.startDate,
        endDate: data.endDate,
        isStartHalfDay: data.isStartHalfDay,
        isEndHalfDay: data.isEndHalfDay,
        applySandwichRule: policy.applySandwichRule,
        holidayDates,
        weeklyOffDates,
      });

      if (breakdown.totalDays <= 0) {
        throw badRequest('Selected date range contains only holidays/weekly-offs');
      }

      const created = await leaveStore.createRequestAtomic({
        employeeId,
        year,
        leaveCode: data.leaveCode,
        startDate: data.startDate,
        endDate: data.endDate,
        isStartHalfDay: data.isStartHalfDay,
        startHalfSlot: data.startHalfSlot,
        isEndHalfDay: data.isEndHalfDay,
        endHalfSlot: data.endHalfSlot,
        totalDays: breakdown.totalDays,
        sandwichDays: breakdown.sandwichDays,
        reason: data.reason,
        attachmentKey: data.attachmentKey ?? null,
        skipBalanceCheck: data.leaveCode === LeaveCode.LOP || policy.allowNegative,
      });

      return reply.code(201).send({ success: true, data: created, requestId: request.requestId });
    },
  );

  app.get('/leaves/requests', { preHandler: [authenticate] }, async (request, reply) => {
    const q = request.query as { employeeId?: string; status?: ApprovalStatus };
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

    const list = await leaveStore.listRequests({
      allowedEmployeeIds,
      employeeId: q.employeeId,
      status: q.status,
    });

    // Attach department coverage impact warning for Managers/HR reviewing pending leaves
    const enriched = await Promise.all(
      list.map(async (r) => {
        const emp = await employeeStore.findById(r.employeeId);
        const deptConcurrentCount =
          emp && r.status === ApprovalStatus.PENDING
            ? await leaveStore.countDepartmentOverlappingApprovedLeaves({
                departmentId: emp.departmentId,
                excludeEmployeeId: emp.id,
                startDate: r.startDate,
                endDate: r.endDate,
              })
            : 0;
        return {
          ...r,
          employeeName: emp ? `${emp.firstName} ${emp.lastName}` : r.employeeId,
          employeeCode: emp?.employeeCode ?? null,
          deptConcurrentLeaves: deptConcurrentCount,
        };
      }),
    );

    return reply.send({ success: true, data: enriched, requestId: request.requestId });
  });

  app.patch(
    '/leaves/requests/:id/review',
    { preHandler: [authenticate, requireRoles(Role.MANAGER, Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = ReviewDecisionSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid leave review payload', { issues: parsed.error.flatten() });
      }

      const existing = await leaveStore.findRequestById(id);
      if (!existing) throw notFound('Leave request not found');
      assertCanAccessEmployee(request.accessScope, existing.employeeId);

      if (
        existing.employeeId === request.authUser!.employeeId &&
        (request.authUser!.role === Role.MANAGER || request.authUser!.role === Role.HR_ADMIN)
      ) {
        throw forbidden('You cannot approve or reject your own leave request');
      }

      const year = Number(existing.startDate.slice(0, 4));
      const month = Number(existing.startDate.slice(5, 7));
      if (await attendanceStore.isMonthLockedForPayroll(year, month)) {
        throw conflict('Cannot review leave in a locked payroll period', ErrorCode.PAYROLL_PERIOD_LOCKED);
      }

      const updated = await leaveStore.reviewRequestAtomic({
        requestId: id,
        decision: parsed.data.decision,
        approverId: request.authUser!.userId,
        rejectionReason: parsed.data.rejectionReason ?? null,
      });

      // Mark AttendanceDaily as ON_LEAVE (or HALF_DAY) upon approval
      if (parsed.data.decision === ApprovalStatus.APPROVED) {
        const dates = enumerateCalendarDates(existing.startDate, existing.endDate);
        for (let i = 0; i < dates.length; i++) {
          const d = dates[i]!;
          const isHalf =
            (i === 0 && existing.isStartHalfDay) ||
            (i === dates.length - 1 && existing.isEndHalfDay);
          await attendanceStore.upsertDailyAttendance({
            employeeId: existing.employeeId,
            attendanceDate: d,
            shiftTemplateId: null,
            status: isHalf ? AttendanceStatus.HALF_DAY : AttendanceStatus.ON_LEAVE,
            firstIn: null,
            lastOut: null,
            grossWorkedMinutes: 0,
            netWorkedMinutes: 0,
            lateByMinutes: 0,
            earlyExitMinutes: 0,
            overtimeMinutes: 0,
            isRegularized: true,
            isLockedForPayroll: false,
            remarks: `Approved ${existing.leaveCode} leave`,
          });
        }
      }

      await auditStore.record({
        actorUserId: request.authUser!.userId,
        action: `LEAVE_${parsed.data.decision}`,
        entityType: 'LeaveRequest',
        entityId: id,
        afterJson: updated,
        ipAddress: request.ip,
      });

      return reply.send({ success: true, data: updated, requestId: request.requestId });
    },
  );

  app.post('/leaves/requests/:id/cancel', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await leaveStore.findRequestById(id);
    if (!existing) throw notFound('Leave request not found');

    const isHrOrAdmin =
      request.authUser!.role === Role.HR_ADMIN || request.authUser!.role === Role.SUPER_ADMIN;
    if (!isHrOrAdmin && existing.employeeId !== request.authUser!.employeeId) {
      throw forbidden('You can only cancel your own leave requests');
    }

    const year = Number(existing.startDate.slice(0, 4));
    const month = Number(existing.startDate.slice(5, 7));
    if (await attendanceStore.isMonthLockedForPayroll(year, month)) {
      throw conflict('Cannot cancel leave in a locked payroll period', ErrorCode.PAYROLL_PERIOD_LOCKED);
    }

    const cancelled = await leaveStore.cancelRequestAtomic({ requestId: id });
    if (existing.status === ApprovalStatus.APPROVED) {
      const dates = enumerateCalendarDates(existing.startDate, existing.endDate);
      await attendanceStore.clearApprovedLeaveDays(existing.employeeId, dates, existing.leaveCode);
    }
    return reply.send({ success: true, data: cancelled, requestId: request.requestId });
  });

  app.get('/holidays', { preHandler: [authenticate] }, async (request, reply) => {
    const q = request.query as { year?: string; locationId?: string };
    const year = q.year ? Number(q.year) : new Date().getUTCFullYear();
    const list = await leaveStore.listHolidays(year, q.locationId ?? null);
    return reply.send({ success: true, data: list, requestId: request.requestId });
  });

  app.post(
    '/holidays',
    { preHandler: [authenticate, requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const parsed = HolidayCreateSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid holiday payload', { issues: parsed.error.flatten() });
      }
      const created = await leaveStore.createHoliday({
        name: parsed.data.name,
        date: parsed.data.date,
        locationId: parsed.data.locationId ?? null,
        isOptional: parsed.data.isOptional,
        year: Number(parsed.data.date.slice(0, 4)),
      });
      return reply.code(201).send({ success: true, data: created, requestId: request.requestId });
    },
  );
}
