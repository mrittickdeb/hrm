import type { FastifyInstance } from 'fastify';
import { ApprovalStatus, AttendanceStatus, Role, toIstDateString } from '@sukhochaya/shared';
import { requireRoles } from '../../plugins/auth.js';
import type { EmployeeStore } from '../employees/employees.store.js';
import type { AttendanceStore } from '../attendance/attendance.store.js';
import type { PayrollStore } from '../payroll/payroll.store.js';
import type { LeaveStore } from '../leaves/leave.store.js';
import type { PerformanceStore } from '../performance/performance.store.js';
import type { NotificationStore } from '../notifications/notifications.store.js';

export function registerDashboardRoutes(
  app: FastifyInstance,
  deps: {
    employeeStore: EmployeeStore;
    attendanceStore: AttendanceStore;
    payrollStore: PayrollStore;
    leaveStore: LeaveStore;
    performanceStore: PerformanceStore;
    notificationStore: NotificationStore;
    authenticate: (req: any, reply: any) => Promise<void>;
  },
) {
  const {
    employeeStore,
    attendanceStore,
    payrollStore,
    leaveStore,
    performanceStore,
    notificationStore,
    authenticate,
  } = deps;

  app.get(
    '/dashboard/hr',
    { preHandler: [authenticate, requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const today = toIstDateString(new Date());
      const year = Number(today.slice(0, 4));
      const [employees, todayRows, corrections, runs, leaveReqs, evals, holidays, announcements] =
        await Promise.all([
          employeeStore.list({}),
          attendanceStore.listDailyRange({ startDate: today, endDate: today }),
          attendanceStore.listCorrections(),
          payrollStore.listRuns(),
          leaveStore.listRequests({ status: ApprovalStatus.PENDING }),
          performanceStore.listEvaluations({}),
          leaveStore.listHolidays(year),
          notificationStore.listActiveAnnouncements({}),
        ]);

      let presentCount = 0;
      let lateCount = 0;
      let onLeaveCount = 0;
      for (const r of todayRows) {
        if (r.status === AttendanceStatus.PRESENT) presentCount++;
        else if (r.status === AttendanceStatus.LATE) lateCount++;
        else if (r.status === AttendanceStatus.ON_LEAVE) onLeaveCount++;
      }

      const absentCount = Math.max(0, employees.length - presentCount - lateCount - onLeaveCount);
      const pendingCorrections = corrections.filter((c) => c.status === ApprovalStatus.PENDING).length;
      const latestRun = runs[0] ?? null;

      const avgRating =
        evals.length > 0
          ? Math.round((evals.reduce((s, e) => s + e.overallRating, 0) / evals.length) * 100) / 100
          : null;

      const upcomingHolidays = holidays.filter((h) => h.date >= today).slice(0, 3);

      return reply.send({
        success: true,
        data: {
          date: today,
          totalEmployees: employees.length,
          presentCount,
          lateCount,
          onLeaveCount,
          absentCount,
          pendingCorrections,
          pendingLeaves: leaveReqs.length,
          latestPayrollRun: latestRun,
          performanceOverview: {
            evaluatedCount: evals.length,
            averageRating: avgRating,
          },
          upcomingHolidays,
          recentAnnouncements: announcements.slice(0, 3),
        },
        requestId: request.requestId,
      });
    },
  );

  app.get(
    '/dashboard/manager',
    { preHandler: [authenticate, requireRoles(Role.MANAGER, Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const today = toIstDateString(new Date());
      const scope = request.accessScope!;
      const allowedEmployeeIds = scope.level === 'TEAM' ? scope.employeeIds : undefined;
      const [team, todayRows, corrections, pendingLeaves, evals] = await Promise.all([
        employeeStore.list({ allowedEmployeeIds }),
        attendanceStore.listDailyRange({ allowedEmployeeIds, startDate: today, endDate: today }),
        attendanceStore.listCorrections(allowedEmployeeIds),
        leaveStore.listRequests({ allowedEmployeeIds, status: ApprovalStatus.PENDING }),
        performanceStore.listEvaluations({ allowedEmployeeIds }),
      ]);

      const avgRating =
        evals.length > 0
          ? Math.round((evals.reduce((s, e) => s + e.overallRating, 0) / evals.length) * 100) / 100
          : null;

      const selfEmpId = request.authUser!.employeeId;
      return reply.send({
        success: true,
        data: {
          date: today,
          teamSize: team.length,
          checkedInToday: todayRows.filter(
            (r) => r.status === AttendanceStatus.PRESENT || r.status === AttendanceStatus.LATE,
          ).length,
          lateToday: todayRows.filter((r) => r.status === AttendanceStatus.LATE).length,
          pendingCorrections: corrections.filter(
            (c) => c.status === ApprovalStatus.PENDING && c.employeeId !== selfEmpId,
          ).length,
          pendingLeaves: pendingLeaves.filter((l) => l.employeeId !== selfEmpId).length,
          teamAverageRating: avgRating,
        },
        requestId: request.requestId,
      });
    },
  );

  app.get('/dashboard/employee', { preHandler: [authenticate] }, async (request, reply) => {
    const employeeId = request.authUser!.employeeId;
    const today = toIstDateString(new Date());
    const monthStart = `${today.slice(0, 7)}-01`;
    const year = Number(today.slice(0, 4));

    const [todayAttendance, monthRecords, payslips, balances, announcements] = await Promise.all([
      employeeId ? attendanceStore.getDailyAttendance(employeeId, today) : Promise.resolve(null),
      employeeId
        ? attendanceStore.listDailyRange({ employeeId, startDate: monthStart, endDate: today })
        : Promise.resolve([]),
      employeeId ? payrollStore.listEmployeeLockedPayslips(employeeId) : Promise.resolve([]),
      employeeId ? leaveStore.listBalances(employeeId, year) : Promise.resolve([]),
      notificationStore.listActiveAnnouncements({ employeeId }),
    ]);

    return reply.send({
      success: true,
      data: {
        date: today,
        todayAttendance,
        monthPresentDays: monthRecords.filter(
          (r) => r.status === AttendanceStatus.PRESENT || r.status === AttendanceStatus.LATE,
        ).length,
        monthLateDays: monthRecords.filter((r) => r.status === AttendanceStatus.LATE).length,
        latestPayslip: payslips[0] ?? null,
        leaveBalances: balances.map((b) => ({
          leaveCode: b.leaveCode,
          available: b.opening + b.accrued - b.used - b.pending - b.lapsed,
        })),
        recentAnnouncements: announcements.slice(0, 3),
      },
      requestId: request.requestId,
    });
  });
}
