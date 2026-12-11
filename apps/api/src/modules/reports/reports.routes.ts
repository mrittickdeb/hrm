import type { FastifyInstance } from 'fastify';
import {
  AttendanceStatus,
  ReportFormat,
  ReportGenerateSchema,
  ReportType,
  Role,
  daysInMonth,
  formatInr,
} from '@sukhochaya/shared';
import { requireRoles } from '../../plugins/auth.js';
import type { EmployeeStore } from '../employees/employees.store.js';
import type { AttendanceStore } from '../attendance/attendance.store.js';
import type { PayrollStore } from '../payroll/payroll.store.js';
import {
  buildAttendanceMusterWorkbook,
  buildPayslipPdfBuffer,
  buildSalaryRegisterWorkbook,
  buildSummaryReportPdfBuffer,
  type AttendanceMusterRow,
} from './reports.generator.js';
import type { ReportStore } from './reports.store.js';
import { badRequest, forbidden, notFound } from '../../utils/errors.js';

export function registerReportRoutes(
  app: FastifyInstance,
  deps: {
    reportStore: ReportStore;
    employeeStore: EmployeeStore;
    attendanceStore: AttendanceStore;
    payrollStore: PayrollStore;
    authenticate: (req: any, reply: any) => Promise<void>;
  },
) {
  const { reportStore, employeeStore, attendanceStore, payrollStore, authenticate } = deps;

  app.post(
    '/reports/generate',
    { preHandler: [authenticate, requireRoles(Role.MANAGER, Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const parsed = ReportGenerateSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid report parameters', { issues: parsed.error.flatten() });
      }
      const { reportType, format, year, month, departmentId } = parsed.data;

      // Managers cannot generate company-wide salary/statutory registers
      if (
        request.authUser!.role === Role.MANAGER &&
        (reportType === ReportType.SALARY_REGISTER ||
          reportType === ReportType.PF_ECR ||
          reportType === ReportType.ESI_CHALLAN)
      ) {
        throw forbidden('Managers cannot export payroll/statutory salary registers');
      }

      const job = await reportStore.createJob({
        requestedById: request.authUser!.userId,
        reportType,
        format,
        filtersJson: { year, month, departmentId: departmentId ?? null },
      });

      const scope = request.accessScope!;
      const allowedEmployeeIds = scope.level === 'TEAM' ? scope.employeeIds : undefined;
      const employees = await employeeStore.list({
        allowedEmployeeIds,
        departmentId: departmentId ?? undefined,
      });

      const monthStr = String(month).padStart(2, '0');
      const startDate = `${year}-${monthStr}-01`;
      const endDate = `${year}-${monthStr}-${String(daysInMonth(year, month)).padStart(2, '0')}`;

      let buffer: Buffer;

      if (
        reportType === ReportType.SALARY_REGISTER ||
        reportType === ReportType.PF_ECR ||
        reportType === ReportType.ESI_CHALLAN
      ) {
        const runs = await payrollStore.listRuns();
        const run = runs.find((r) => r.year === year && r.month === month);
        const runDetails = run ? await payrollStore.findRunById(run.id) : null;
        const slips = runDetails?.payslips ?? [];

        buffer =
          format === ReportFormat.XLSX
            ? await buildSalaryRegisterWorkbook({ year, month, payslips: slips })
            : await buildSummaryReportPdfBuffer({
                title: `${reportType} — ${monthStr}/${year}`,
                subtitle: `Employees: ${slips.length}`,
                lines: slips.map(
                  (s) =>
                    `${String(s.snapshotJson.employeeCode ?? s.employeeId)} | ${String(
                      s.snapshotJson.fullName ?? '',
                    )} | Gross: ${formatInr(s.grossEarnedPaise)} | EPF: ${formatInr(
                      s.epfEmployeePaise,
                    )} | Net: ${formatInr(s.netPayPaise)}`,
                ),
              });
      } else {
        const musterRows: AttendanceMusterRow[] = [];
        for (const emp of employees) {
          const dailies = await attendanceStore.listDailyRange({
            employeeId: emp.id,
            startDate,
            endDate,
          });
          let presentDays = 0;
          let lateDays = 0;
          let halfDays = 0;
          let leaveDays = 0;
          let absentDays = 0;
          let otMins = 0;
          for (const d of dailies) {
            if (d.status === AttendanceStatus.PRESENT) presentDays += 1;
            else if (d.status === AttendanceStatus.LATE) lateDays += 1;
            else if (d.status === AttendanceStatus.HALF_DAY) halfDays += 1;
            else if (d.status === AttendanceStatus.ON_LEAVE) leaveDays += 1;
            else if (d.status === AttendanceStatus.ABSENT) absentDays += 1;
            otMins += d.overtimeMinutes;
          }
          musterRows.push({
            employeeCode: emp.employeeCode,
            fullName: `${emp.firstName} ${emp.lastName}`,
            presentDays,
            lateDays,
            halfDays,
            leaveDays,
            absentDays,
            overtimeHours: Math.round((otMins / 60) * 100) / 100,
          });
        }

        buffer =
          format === ReportFormat.XLSX
            ? await buildAttendanceMusterWorkbook({ year, month, rows: musterRows })
            : await buildSummaryReportPdfBuffer({
                title: `${reportType} — ${monthStr}/${year}`,
                subtitle: `Total Employees: ${musterRows.length}`,
                lines: musterRows.map(
                  (r) =>
                    `${r.employeeCode} | ${r.fullName} | P:${r.presentDays} L:${r.lateDays} HD:${r.halfDays} LV:${r.leaveDays} AB:${r.absentDays} OT:${r.overtimeHours}h`,
                ),
              });
      }

      const ext = format === ReportFormat.XLSX ? 'xlsx' : 'pdf';
      const storageKey = `orgs/sukhochaya/reports/${job.id}.${ext}`;
      await reportStore.saveBinary(storageKey, buffer);
      const completed = await reportStore.completeJob(job.id, storageKey);

      return reply.code(201).send({ success: true, data: completed, requestId: request.requestId });
    },
  );

  app.get('/reports/jobs', { preHandler: [authenticate] }, async (request, reply) => {
    const jobs = await reportStore.listJobs(request.authUser!.userId);
    return reply.send({ success: true, data: jobs, requestId: request.requestId });
  });

  app.get('/reports/jobs/:id', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const job = await reportStore.findJobById(id);
    if (!job) throw notFound('Report job not found');
    if (
      job.requestedById !== request.authUser!.userId &&
      request.authUser!.role !== Role.HR_ADMIN &&
      request.authUser!.role !== Role.SUPER_ADMIN
    ) {
      throw forbidden('Cannot access another user report job');
    }
    return reply.send({ success: true, data: job, requestId: request.requestId });
  });

  app.get('/reports/jobs/:id/download', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const job = await reportStore.findJobById(id);
    if (!job || !job.storageKey) throw notFound('Report file not available');
    if (
      job.requestedById !== request.authUser!.userId &&
      request.authUser!.role !== Role.HR_ADMIN &&
      request.authUser!.role !== Role.SUPER_ADMIN
    ) {
      throw forbidden('Cannot download another user report');
    }

    const buf = await reportStore.readBinary(job.storageKey);
    if (!buf) throw notFound('Report binary expired or missing');

    const isXlsx = job.format === ReportFormat.XLSX;
    reply.header(
      'Content-Type',
      isXlsx
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : 'application/pdf',
    );
    reply.header(
      'Content-Disposition',
      `attachment; filename="${job.reportType.toLowerCase()}.${isXlsx ? 'xlsx' : 'pdf'}"`,
    );
    return reply.send(buf);
  });

  app.get('/payroll/payslips/:id/pdf', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const employeeId = request.authUser!.employeeId;
    const isHr =
      request.authUser!.role === Role.HR_ADMIN || request.authUser!.role === Role.SUPER_ADMIN;

    let targetSlip = null;
    if (isHr) {
      const runs = await payrollStore.listRuns();
      for (const r of runs) {
        const detail = await payrollStore.findRunById(r.id);
        const hit = detail?.payslips.find((s) => s.id === id);
        if (hit) {
          targetSlip = hit;
          break;
        }
      }
    } else if (employeeId) {
      const mySlips = await payrollStore.listEmployeeLockedPayslips(employeeId);
      targetSlip = mySlips.find((s) => s.id === id) ?? null;
    }

    if (!targetSlip) throw notFound('Payslip not found or not yet locked');
    const pdfBuf = await buildPayslipPdfBuffer(targetSlip);

    reply.header('Content-Type', 'application/pdf');
    reply.header(
      'Content-Disposition',
      `attachment; filename="payslip-${targetSlip.year}-${String(targetSlip.month).padStart(2, '0')}.pdf"`,
    );
    return reply.send(pdfBuf);
  });

  app.get(
    '/analytics/payroll-trend',
    { preHandler: [authenticate, requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const runs = await payrollStore.listRuns();
      const series = runs
        .slice(0, 12)
        .map((r) => ({
          year: r.year,
          month: r.month,
          status: r.status,
          totalEmployees: r.totalEmployees,
          totalGrossPaise: r.totalGrossPaise,
          totalDeductionsPaise: r.totalDeductionsPaise,
          totalNetPayPaise: r.totalNetPayPaise,
          totalEmployerStatutoryPaise: r.totalEmployerPfPaise + r.totalEmployerEsiPaise,
        }))
        .reverse();

      return reply.send({ success: true, data: series, requestId: request.requestId });
    },
  );
}
