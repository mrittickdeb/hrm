import type { FastifyInstance } from 'fastify';
import {
  AttendanceStatus,
  CalendarDateSchema,
  ErrorCode,
  PayrollRunStatus,
  Role,
  daysInMonth,
} from '@sukhochaya/shared';
import { z } from 'zod';
import { assertCanAccessEmployee, requireRoles } from '../../plugins/auth.js';
import type { IdempotencyStore } from '../../plugins/idempotency.js';
import { withIdempotency } from '../../plugins/idempotency.js';
import type { AuditStore } from '../audit/audit.store.js';
import type { AttendanceStore } from '../attendance/attendance.store.js';
import type { EmployeeStore } from '../employees/employees.store.js';
import { computeEmployeePayslip } from './payroll.engine.js';
import type { PayrollStore, PayslipRecord } from './payroll.store.js';
import { badRequest, conflict, forbidden, notFound } from '../../utils/errors.js';

const SalaryStructureSchema = z.object({
  employeeId: z.string().min(1),
  effectiveFrom: CalendarDateSchema,
  monthlyCtcPaise: z.number().int().positive(),
  basicPaise: z.number().int().nonnegative(),
  hraPaise: z.number().int().nonnegative(),
  conveyancePaise: z.number().int().nonnegative().default(0),
  medicalAllowancePaise: z.number().int().nonnegative().default(0),
  specialAllowancePaise: z.number().int().nonnegative().default(0),
  fixedIncentivePaise: z.number().int().nonnegative().default(0),
  overtimeHourlyRatePaise: z.number().int().positive().nullable().default(null),
});

const RunPayrollSchema = z.object({
  year: z.number().int().min(2020).max(2100),
  month: z.number().int().min(1).max(12),
});

const MarkPaidSchema = z.object({
  paymentReference: z.string().trim().min(3).max(120),
});

export function registerPayrollRoutes(
  app: FastifyInstance,
  deps: {
    payrollStore: PayrollStore;
    employeeStore: EmployeeStore;
    attendanceStore: AttendanceStore;
    auditStore: AuditStore;
    idempotencyStore: IdempotencyStore;
    authenticate: (req: any, reply: any) => Promise<void>;
  },
) {
  const { payrollStore, employeeStore, attendanceStore, auditStore, idempotencyStore, authenticate } =
    deps;

  app.post(
    '/payroll/salary-structure',
    { preHandler: [authenticate, requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const parsed = SalaryStructureSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid salary structure payload', { issues: parsed.error.flatten() });
      }
      const emp = await employeeStore.findById(parsed.data.employeeId);
      if (!emp) throw notFound('Employee not found');
      if (request.authUser!.role === Role.HR_ADMIN) {
        if (emp.id === request.authUser!.employeeId) {
          throw forbidden('HR Admin cannot modify their own salary structure');
        }
        if (emp.role === Role.SUPER_ADMIN) {
          throw forbidden('HR Admin cannot modify Super Admin salary structure');
        }
      }

      const created = await payrollStore.createSalaryStructure({
        ...parsed.data,
        createdById: request.authUser!.userId,
      });

      await auditStore.record({
        actorUserId: request.authUser!.userId,
        action: 'SALARY_STRUCTURE_UPDATED',
        entityType: 'SalaryStructure',
        entityId: created.id,
        afterJson: created,
        ipAddress: request.ip,
      });

      return reply.code(201).send({ success: true, data: created, requestId: request.requestId });
    },
  );

  app.get(
    '/payroll/salary-structure/:employeeId',
    { preHandler: [authenticate] },
    async (request, reply) => {
      const { employeeId } = request.params as { employeeId: string };
      if (
        request.authUser!.role !== Role.HR_ADMIN &&
        request.authUser!.role !== Role.SUPER_ADMIN &&
        request.authUser!.employeeId !== employeeId
      ) {
        throw forbidden('Only HR/Admin or the employee themselves can view salary structure');
      }
      assertCanAccessEmployee(request.accessScope, employeeId);
      const list = await payrollStore.listSalaryStructures(employeeId);
      return reply.send({ success: true, data: list, requestId: request.requestId });
    },
  );

  app.post(
    '/payroll/runs',
    {
      preHandler: [
        authenticate,
        requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN),
        withIdempotency(idempotencyStore),
      ],
    },
    async (request, reply) => {
      const parsed = RunPayrollSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid payroll run parameters', { issues: parsed.error.flatten() });
      }
      const { year, month } = parsed.data;
      if (await attendanceStore.isMonthLockedForPayroll(year, month)) {
        throw conflict('Payroll for this month is already locked', ErrorCode.PAYROLL_PERIOD_LOCKED);
      }

      const calDays = daysInMonth(year, month);
      const monthStr = String(month).padStart(2, '0');
      const startDate = `${year}-${monthStr}-01`;
      const endDate = `${year}-${monthStr}-${String(calDays).padStart(2, '0')}`;

      const employees = await employeeStore.list({});
      const warnings: Array<{ employeeId: string; employeeCode: string; issue: string }> = [];
      const payslipInputs: Array<Omit<PayslipRecord, 'id' | 'payrollRunId'>> = [];

      for (const emp of employees) {
        if (emp.joiningDate > endDate || (emp.exitDate && emp.exitDate < startDate)) {
          continue;
        }
        const structures = await payrollStore.getEffectiveStructuresForMonth(emp.id, year, month);
        if (structures.length === 0) {
          warnings.push({
            employeeId: emp.id,
            employeeCode: emp.employeeCode,
            issue: 'No active salary structure configured for this month; skipped',
          });
          continue;
        }

        const dailies = await attendanceStore.listDailyRange({
          employeeId: emp.id,
          startDate,
          endDate,
        });

        let presentDays = 0;
        let paidLeaveDays = 0;
        let lopDays = 0;
        let overtimeMinutes = 0;
        let missingOutCount = 0;

        for (const d of dailies) {
          if (
            d.status === AttendanceStatus.PRESENT ||
            d.status === AttendanceStatus.LATE ||
            d.status === AttendanceStatus.HOLIDAY ||
            d.status === AttendanceStatus.WEEKLY_OFF
          ) {
            presentDays += 1;
          } else if (d.status === AttendanceStatus.HALF_DAY) {
            presentDays += 0.5;
            lopDays += 0.5;
          } else if (d.status === AttendanceStatus.ON_LEAVE) {
            paidLeaveDays += 1;
          } else if (d.status === AttendanceStatus.MISSING_OUT_PUNCH) {
            missingOutCount += 1;
            lopDays += 1;
          } else if (d.status === AttendanceStatus.ABSENT) {
            lopDays += 1;
          }
          overtimeMinutes += d.overtimeMinutes;
        }

        if (missingOutCount > 0) {
          warnings.push({
            employeeId: emp.id,
            employeeCode: emp.employeeCode,
            issue: `${missingOutCount} day(s) have MISSING_OUT_PUNCH`,
          });
        }

        // Unrecorded days treated as paid calendar continuity unless marked ABSENT, adjusted for join/exit
        const effStartDay =
          emp.joiningDate > startDate ? Math.min(calDays, Number(emp.joiningDate.slice(8, 10))) : 1;
        const effEndDay =
          emp.exitDate && emp.exitDate < endDate ? Number(emp.exitDate.slice(8, 10)) : calDays;
        const activeDays = Math.max(0, effEndDay - effStartDay + 1);
        const payableDays = Math.max(0, activeDays - lopDays);

        const loc = await employeeStore.getLocationMeta(emp.locationId);
        const latestStruct = structures[structures.length - 1]!;

        const computed = computeEmployeePayslip({
          employeeId: emp.id,
          year,
          month,
          stateCode: loc?.stateCode ?? 'WB',
          joiningDate: emp.joiningDate,
          exitDate: emp.exitDate,
          presentDays: dailies.length > 0 ? presentDays : payableDays,
          paidLeaveDays,
          lopDays,
          overtimeMinutes,
          overtimeMultiplier: 2.0,
          isOvertimeEligible: emp.isOvertimeEligible,
          isPfApplicable: emp.isPfApplicable,
          isPfCappedAt15k: emp.isPfCappedAt15k,
          isEpsEligible: emp.isEpsEligible,
          isEsicApplicable: emp.isEsicApplicable,
          esicContributionPeriodLocked: false,
          isPtApplicable: emp.isPtApplicable,
          taxRegime: emp.taxRegime,
          ytdTaxableIncomePaise: 0,
          ytdTdsDeductedPaise: 0,
          segments: [
            {
              effectiveFromDay: effStartDay,
              effectiveToDay: effEndDay,
              payableDaysInSegment: payableDays,
              basicPaise: latestStruct.basicPaise,
              hraPaise: latestStruct.hraPaise,
              conveyancePaise: latestStruct.conveyancePaise,
              medicalAllowancePaise: latestStruct.medicalAllowancePaise,
              specialAllowancePaise: latestStruct.specialAllowancePaise,
              fixedIncentivePaise: latestStruct.fixedIncentivePaise,
              overtimeHourlyRatePaise: latestStruct.overtimeHourlyRatePaise,
            },
          ],
        });

        payslipInputs.push({
          employeeId: emp.id,
          year,
          month,
          ...computed,
          paymentStatus: 'PENDING',
          paymentReference: null,
          snapshotJson: {
            employeeCode: emp.employeeCode,
            fullName: `${emp.firstName} ${emp.lastName}`,
            panNumber: emp.panNumber,
            uanNumber: emp.uanNumber,
            esicNumber: emp.esicNumber,
            bankAccountNumber: emp.bankAccountNumber,
            bankIfsc: emp.bankIfsc,
          },
        });
      }

      const result = await payrollStore.upsertPayrollRunWithPayslips({
        year,
        month,
        initiatedById: request.authUser!.userId,
        payslips: payslipInputs,
      });

      return reply.code(201).send({
        success: true,
        data: { ...result, warnings },
        requestId: request.requestId,
      });
    },
  );

  app.get(
    '/payroll/runs',
    { preHandler: [authenticate, requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const runs = await payrollStore.listRuns();
      return reply.send({ success: true, data: runs, requestId: request.requestId });
    },
  );

  app.get(
    '/payroll/runs/:id',
    { preHandler: [authenticate, requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const found = await payrollStore.findRunById(id);
      if (!found) throw notFound('Payroll run not found');
      return reply.send({ success: true, data: found, requestId: request.requestId });
    },
  );

  app.post(
    '/payroll/runs/:id/lock',
    {
      preHandler: [
        authenticate,
        requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN),
        withIdempotency(idempotencyStore),
      ],
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const found = await payrollStore.findRunById(id);
      if (!found) throw notFound('Payroll run not found');
      if (
        found.run.status === PayrollRunStatus.LOCKED ||
        found.run.status === PayrollRunStatus.PAID
      ) {
        throw conflict('Payroll run is already locked', ErrorCode.PAYROLL_PERIOD_LOCKED);
      }

      const locked = await payrollStore.lockRun(id, request.authUser!.userId);
      await attendanceStore.lockMonthForPayroll(locked.year, locked.month);

      await auditStore.record({
        actorUserId: request.authUser!.userId,
        action: 'PAYROLL_RUN_LOCKED',
        entityType: 'PayrollRun',
        entityId: locked.id,
        afterJson: { year: locked.year, month: locked.month, totalNetPayPaise: locked.totalNetPayPaise },
        ipAddress: request.ip,
      });

      return reply.send({ success: true, data: locked, requestId: request.requestId });
    },
  );

  app.post(
    '/payroll/runs/:id/mark-paid',
    { preHandler: [authenticate, requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = MarkPaidSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid payment reference', { issues: parsed.error.flatten() });
      }
      const found = await payrollStore.findRunById(id);
      if (!found) throw notFound('Payroll run not found');
      if (found.run.status !== PayrollRunStatus.LOCKED) {
        throw conflict('Payroll run must be LOCKED before marking as PAID');
      }

      const paid = await payrollStore.markRunPaid(id, parsed.data.paymentReference);
      await auditStore.record({
        actorUserId: request.authUser!.userId,
        action: 'PAYROLL_RUN_MARKED_PAID',
        entityType: 'PayrollRun',
        entityId: paid.id,
        afterJson: { paymentReference: parsed.data.paymentReference },
        ipAddress: request.ip,
      });

      return reply.send({ success: true, data: paid, requestId: request.requestId });
    },
  );

  app.get('/payroll/my-payslips', { preHandler: [authenticate] }, async (request, reply) => {
    const employeeId = request.authUser!.employeeId;
    if (!employeeId) throw forbidden('User has no linked employee profile');
    const payslips = await payrollStore.listEmployeeLockedPayslips(employeeId);
    return reply.send({ success: true, data: payslips, requestId: request.requestId });
  });
}
