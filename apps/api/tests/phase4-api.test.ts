import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AttendanceStatus,
  CandidateStage,
  ReportFormat,
  ReportType,
  Role,
  WorkerCategory,
  rupeesToPaise,
} from '@sukhochaya/shared';
import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { InMemoryAuthStore } from '../src/modules/auth/auth.store.js';
import { InMemoryAuditStore } from '../src/modules/audit/audit.store.js';
import { InMemoryEmployeeStore } from '../src/modules/employees/employees.store.js';
import { InMemoryAttendanceStore } from '../src/modules/attendance/attendance.store.js';
import { InMemoryPayrollStore } from '../src/modules/payroll/payroll.store.js';
import { InMemoryRecruitmentStore } from '../src/modules/recruitment/recruitment.store.js';
import { InMemoryReportStore } from '../src/modules/reports/reports.store.js';
import { InMemoryScopeResolver } from '../src/plugins/scope.prisma.js';
import { hashSecret } from '../src/utils/crypto.js';
import type { FileUrlSigner } from '../src/modules/files/files.routes.js';

class FakeFileSigner implements FileUrlSigner {
  async getUploadUrl(params: { key: string }) {
    return `https://minio.local/upload/${params.key}`;
  }
  async getDownloadUrl(key: string) {
    return `https://minio.local/download/${key}`;
  }
}

describe('Phase 4 Integration: Recruitment Atomic Onboarding & Excel/PDF Reports + Analytics', () => {
  const env = loadEnv({ NODE_ENV: 'test' });
  const authStore = new InMemoryAuthStore();
  const auditStore = new InMemoryAuditStore();
  const employeeStore = new InMemoryEmployeeStore();
  const attendanceStore = new InMemoryAttendanceStore();
  const payrollStore = new InMemoryPayrollStore();
  const recruitmentStore = new InMemoryRecruitmentStore({ employeeStore, payrollStore });
  const reportStore = new InMemoryReportStore();
  const scopeResolver = new InMemoryScopeResolver();
  let app: Awaited<ReturnType<typeof buildApp>>;

  let hrToken = '';
  let mgrToken = '';

  beforeAll(async () => {
    const passHash = await hashSecret('Secret@123');
    employeeStore.locations.set('loc_plant1', {
      id: 'loc_plant1',
      latitude: 22.5726,
      longitude: 88.1872,
      geofenceRadius: 200,
      stateCode: 'WB',
    });

    authStore.users.set('u_hr', {
      id: 'u_hr',
      email: 'hr@sukhochaya.in',
      phone: '+919830000301',
      passwordHash: passHash,
      pinHash: null,
      role: Role.HR_ADMIN,
      isActive: true,
      mustChangePassword: false,
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: null,
      employeeId: 'emp_hr',
    });
    authStore.users.set('u_mgr', {
      id: 'u_mgr',
      email: 'mgr@sukhochaya.in',
      phone: '+919830000302',
      passwordHash: passHash,
      pinHash: null,
      role: Role.MANAGER,
      isActive: true,
      mustChangePassword: false,
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: null,
      employeeId: 'emp_mgr',
    });

    app = await buildApp({
      env,
      authStore,
      auditStore,
      employeeStore,
      attendanceStore,
      payrollStore,
      recruitmentStore,
      reportStore,
      scopeResolver,
      fileUrlSigner: new FakeFileSigner(),
    });
    await app.ready();

    hrToken = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { identifier: '+919830000301', password: 'Secret@123', deviceId: 'dev_hr' },
      })
    ).json().data.accessToken;
    mgrToken = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { identifier: '+919830000302', password: 'Secret@123', deviceId: 'dev_mgr' },
      })
    ).json().data.accessToken;
  });

  afterAll(async () => {
    await app.close();
  });

  it('tracks recruitment pipeline and atomically onboards HIRED candidate into active Employee + SalaryStructure', async () => {
    const jobRes = await app.inject({
      method: 'POST',
      url: '/api/v1/recruitment/jobs',
      headers: { authorization: `Bearer ${hrToken}` },
      payload: {
        title: 'Packaging Line Operator',
        departmentId: 'dept_prod',
        designationId: 'desig_op',
        locationId: 'loc_plant1',
        openingsCount: 2,
        salaryMinPaise: rupeesToPaise(16_000),
        salaryMaxPaise: rupeesToPaise(20_000),
        description: 'Operate automated pouch sealing line at Plant 1 Howrah.',
      },
    });
    expect(jobRes.statusCode).toBe(201);
    const jobId = jobRes.json().data.id;

    const candRes = await app.inject({
      method: 'POST',
      url: '/api/v1/recruitment/candidates',
      headers: { authorization: `Bearer ${hrToken}` },
      payload: {
        jobPostingId: jobId,
        fullName: 'Bikramjit Roy',
        phone: '+919830000999',
        email: 'bikram@example.com',
        resumeStorageKey: 'orgs/sukhochaya/resume/unassigned/bikram.pdf',
        experienceYears: 3.5,
      },
    });
    expect(candRes.statusCode).toBe(201);
    const candId = candRes.json().data.id;

    // Cannot onboard before HIRED stage
    const earlyOnboard = await app.inject({
      method: 'POST',
      url: `/api/v1/recruitment/candidates/${candId}/onboard`,
      headers: { authorization: `Bearer ${hrToken}` },
      payload: {
        joiningDate: '2026-12-01',
        monthlyCtcPaise: rupeesToPaise(18_500),
        basicPaise: rupeesToPaise(10_000),
        hraPaise: rupeesToPaise(5_000),
        conveyancePaise: rupeesToPaise(1_600),
        specialAllowancePaise: rupeesToPaise(1_900),
      },
    });
    expect(earlyOnboard.statusCode).toBe(409);

    // Move to HIRED
    const hireRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/recruitment/candidates/${candId}/stage`,
      headers: { authorization: `Bearer ${hrToken}` },
      payload: {
        stage: CandidateStage.HIRED,
        evaluationScore: 4.5,
        evaluationNotes: 'Strong practical machine test',
      },
    });
    expect(hireRes.statusCode).toBe(200);

    // Atomic Onboarding
    const onboardRes = await app.inject({
      method: 'POST',
      url: `/api/v1/recruitment/candidates/${candId}/onboard`,
      headers: { authorization: `Bearer ${hrToken}` },
      payload: {
        joiningDate: '2026-12-01',
        workerCategory: WorkerCategory.FACTORY_SHIFT,
        monthlyCtcPaise: rupeesToPaise(18_500),
        basicPaise: rupeesToPaise(10_000),
        hraPaise: rupeesToPaise(5_000),
        conveyancePaise: rupeesToPaise(1_600),
        specialAllowancePaise: rupeesToPaise(1_900),
      },
    });
    expect(onboardRes.statusCode).toBe(201);
    const { employeeId, employeeCode } = onboardRes.json().data;
    expect(employeeCode).toBe('SKC-2026-0001');

    // Verify SalaryStructure was atomically created
    const salList = await payrollStore.listSalaryStructures(employeeId);
    expect(salList).toHaveLength(1);
    expect(salList[0]!.monthlyCtcPaise).toBe(rupeesToPaise(18_500));

    // Double onboarding must fail with 409
    const doubleOnboard = await app.inject({
      method: 'POST',
      url: `/api/v1/recruitment/candidates/${candId}/onboard`,
      headers: { authorization: `Bearer ${hrToken}` },
      payload: {
        joiningDate: '2026-12-01',
        monthlyCtcPaise: rupeesToPaise(18_500),
        basicPaise: rupeesToPaise(10_000),
        hraPaise: rupeesToPaise(5_000),
      },
    });
    expect(doubleOnboard.statusCode).toBe(409);
  });

  it('generates real parseable Excel (.xlsx) and PDF (.pdf) reports, PDF payslips, and payroll trend analytics', async () => {
    const employees = await employeeStore.list({});
    const emp = employees[0]!;

    await attendanceStore.upsertDailyAttendance({
      employeeId: emp.id,
      attendanceDate: '2026-12-02',
      shiftTemplateId: null,
      status: AttendanceStatus.PRESENT,
      firstIn: null,
      lastOut: null,
      grossWorkedMinutes: 540,
      netWorkedMinutes: 510,
      lateByMinutes: 0,
      earlyExitMinutes: 0,
      overtimeMinutes: 60,
      isRegularized: false,
      isLockedForPayroll: false,
      remarks: null,
    });

    // Run & lock Dec 2026 payroll
    const runRes = await app.inject({
      method: 'POST',
      url: '/api/v1/payroll/runs',
      headers: { authorization: `Bearer ${hrToken}` },
      payload: { year: 2026, month: 12 },
    });
    expect(runRes.statusCode).toBe(201);
    const runId = runRes.json().data.run.id;
    const slipId = runRes.json().data.payslips[0].id;

    await app.inject({
      method: 'POST',
      url: `/api/v1/payroll/runs/${runId}/lock`,
      headers: { authorization: `Bearer ${hrToken}` },
    });

    // Manager blocked from SALARY_REGISTER
    const mgrForbidden = await app.inject({
      method: 'POST',
      url: '/api/v1/reports/generate',
      headers: { authorization: `Bearer ${mgrToken}` },
      payload: {
        reportType: ReportType.SALARY_REGISTER,
        format: ReportFormat.XLSX,
        year: 2026,
        month: 12,
      },
    });
    expect(mgrForbidden.statusCode).toBe(403);

    // HR generates Salary Register XLSX & reads workbook back with ExcelJS
    const salRep = await app.inject({
      method: 'POST',
      url: '/api/v1/reports/generate',
      headers: { authorization: `Bearer ${hrToken}` },
      payload: {
        reportType: ReportType.SALARY_REGISTER,
        format: ReportFormat.XLSX,
        year: 2026,
        month: 12,
      },
    });
    expect(salRep.statusCode).toBe(201);
    const salJobId = salRep.json().data.id;

    const xlsxDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/reports/jobs/${salJobId}/download`,
      headers: { authorization: `Bearer ${hrToken}` },
    });
    expect(xlsxDownload.statusCode).toBe(200);
    expect(xlsxDownload.headers['content-type']).toContain('spreadsheetml.sheet');

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxDownload.rawPayload as any);
    const sheet = wb.worksheets[0]!;
    expect(sheet.getRow(1).getCell(1).value).toBe('Employee ID');
    expect(sheet.getRow(2).getCell(1).value).toBe(emp.employeeCode);
    expect(sheet.getRow(3).getCell(1).value).toBe('TOTAL');

    // Generate Attendance Muster PDF & verify %PDF- binary header
    const attPdfRep = await app.inject({
      method: 'POST',
      url: '/api/v1/reports/generate',
      headers: { authorization: `Bearer ${hrToken}` },
      payload: {
        reportType: ReportType.ATTENDANCE_MUSTER,
        format: ReportFormat.PDF,
        year: 2026,
        month: 12,
      },
    });
    const pdfDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/reports/jobs/${attPdfRep.json().data.id}/download`,
      headers: { authorization: `Bearer ${hrToken}` },
    });
    expect(pdfDownload.statusCode).toBe(200);
    expect(pdfDownload.rawPayload.subarray(0, 5).toString('utf8')).toBe('%PDF-');

    // Direct PDF payslip download
    const payslipPdf = await app.inject({
      method: 'GET',
      url: `/api/v1/payroll/payslips/${slipId}/pdf`,
      headers: { authorization: `Bearer ${hrToken}` },
    });
    expect(payslipPdf.statusCode).toBe(200);
    expect(payslipPdf.rawPayload.subarray(0, 5).toString('utf8')).toBe('%PDF-');

    // Payroll expenditure trend analytics
    const trendRes = await app.inject({
      method: 'GET',
      url: '/api/v1/analytics/payroll-trend',
      headers: { authorization: `Bearer ${hrToken}` },
    });
    expect(trendRes.statusCode).toBe(200);
    expect(trendRes.json().data).toHaveLength(1);
    expect(trendRes.json().data[0].totalEmployees).toBe(1);
  });
});
