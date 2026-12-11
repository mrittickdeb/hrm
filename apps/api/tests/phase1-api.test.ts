import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AttendanceStatus, Role, rupeesToPaise } from '@sukhochaya/shared';
import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { InMemoryAuthStore } from '../src/modules/auth/auth.store.js';
import { InMemoryAuditStore } from '../src/modules/audit/audit.store.js';
import { InMemoryEmployeeStore } from '../src/modules/employees/employees.store.js';
import { InMemoryAttendanceStore } from '../src/modules/attendance/attendance.store.js';
import { InMemoryPayrollStore } from '../src/modules/payroll/payroll.store.js';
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

describe('Phase 1 End-to-End Integration: Employees -> Attendance -> Payroll -> Lock -> Dashboards', () => {
  const env = loadEnv({ NODE_ENV: 'test' });
  const authStore = new InMemoryAuthStore();
  const auditStore = new InMemoryAuditStore();
  const employeeStore = new InMemoryEmployeeStore();
  const attendanceStore = new InMemoryAttendanceStore();
  const payrollStore = new InMemoryPayrollStore();
  const scopeResolver = new InMemoryScopeResolver();
  let app: Awaited<ReturnType<typeof buildApp>>;

  let hrToken = '';
  let mgrToken = '';
  let empToken = '';
  let empId = '';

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
      phone: '+919830000002',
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
      phone: '+919830000003',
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

    // Seed manager employee record
    employeeStore.employees.set('emp_mgr', {
      id: 'emp_mgr',
      employeeCode: 'SKC-2025-0001',
      userId: 'u_mgr',
      firstName: 'Subrata',
      lastName: 'Mondal',
      phone: '+919830000003',
      email: 'mgr@sukhochaya.in',
      role: Role.MANAGER,
      departmentId: 'dept_prod',
      designationId: 'desig_sup',
      locationId: 'loc_plant1',
      managerId: null,
      workerCategory: 'FACTORY_SHIFT',
      employmentStatus: 'CONFIRMED',
      joiningDate: '2025-01-01',
      exitDate: null,
      biometricUserId: '1003',
      panNumber: 'ABCDE1234F',
      aadhaarLast4: '1234',
      uanNumber: '100998877',
      esicNumber: null,
      bankAccountNumber: '9988776655',
      bankIfsc: 'SBIN0001234',
      isPfApplicable: true,
      isPfCappedAt15k: true,
      isEpsEligible: true,
      isEsicApplicable: false,
      isPtApplicable: true,
      taxRegime: 'NEW',
      isOvertimeEligible: false,
      allowMobilePunch: true,
      deletedAt: null,
    });

    app = await buildApp({
      env,
      authStore,
      auditStore,
      employeeStore,
      attendanceStore,
      payrollStore,
      scopeResolver,
      fileUrlSigner: new FakeFileSigner(),
    });
    await app.ready();

    hrToken = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { identifier: 'hr@sukhochaya.in', password: 'Secret@123', deviceId: 'dev_hr_01' },
      })
    ).json().data.accessToken;

    mgrToken = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { identifier: 'mgr@sukhochaya.in', password: 'Secret@123', deviceId: 'dev_mgr_01' },
      })
    ).json().data.accessToken;
  });

  afterAll(async () => {
    await app.close();
  });

  it('registers employee with sequential code, enforces cycle guard, and redacts sensitive fields from Manager', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/employees',
      headers: { authorization: `Bearer ${hrToken}` },
      payload: {
        firstName: 'Ramesh',
        lastName: 'Das',
        phone: '+919830000010',
        email: 'ramesh.das@sukhochaya.in',
        role: Role.EMPLOYEE,
        departmentId: 'dept_prod',
        designationId: 'desig_op',
        locationId: 'loc_plant1',
        managerId: 'emp_mgr',
        workerCategory: 'FACTORY_SHIFT',
        joiningDate: '2026-01-01',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json().data;
    expect(created.employeeCode).toBe('SKC-2026-0001');
    empId = created.id;

    // Add sensitive KYC directly for test and register user login
    employeeStore.employees.get(empId)!.panNumber = 'WXYZP9999K';
    employeeStore.employees.get(empId)!.bankAccountNumber = '112233445566';
    scopeResolver.setSubordinates('emp_mgr', [empId]);

    const passHash = await hashSecret('Secret@123');
    authStore.users.set('u_ramesh', {
      id: 'u_ramesh',
      email: 'ramesh.das@sukhochaya.in',
      phone: '+919830000010',
      passwordHash: passHash,
      pinHash: null,
      role: Role.EMPLOYEE,
      isActive: true,
      mustChangePassword: false,
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: null,
      employeeId: empId,
    });
    empToken = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { identifier: '+919830000010', password: 'Secret@123', deviceId: 'dev_emp_01' },
      })
    ).json().data.accessToken;

    // Cycle check: setting emp_mgr's manager to empId must be rejected!
    const cycleRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/employees/emp_mgr`,
      headers: { authorization: `Bearer ${hrToken}` },
      payload: { managerId: empId },
    });
    expect(cycleRes.statusCode).toBe(400);

    // Manager reading Ramesh's profile must have PAN/Bank redacted!
    const mgrRead = await app.inject({
      method: 'GET',
      url: `/api/v1/employees/${empId}`,
      headers: { authorization: `Bearer ${mgrToken}` },
    });
    expect(mgrRead.statusCode).toBe(200);
    expect(mgrRead.json().data.panNumber).toBe('REDACTED');
    expect(mgrRead.json().data.bankAccountNumber).toBeNull();
  });

  it('handles GPS punches, mock-location rejection, idempotency, offline sync, and corrections', async () => {
    // 1. Mock location rejected
    const mockRes = await app.inject({
      method: 'POST',
      url: '/api/v1/attendance/punch',
      headers: { authorization: `Bearer ${empToken}` },
      payload: {
        clientOfflineId: crypto.randomUUID(),
        punchTimeIso: '2026-11-10T09:30:00+05:30',
        latitude: 22.5726,
        longitude: 88.1872,
        gpsAccuracyMeters: 15,
        isMockLocation: true,
      },
    });
    expect(mockRes.statusCode).toBe(422);
    expect(mockRes.json().error.code).toBe('MOCK_LOCATION_DETECTED');

    // 2. Valid check-in + check-out via offline-sync (twice to verify deduplication)
    const offlineId1 = crypto.randomUUID();
    const offlineId2 = crypto.randomUUID();
    const syncPayload = {
      punches: [
        {
          clientOfflineId: offlineId1,
          punchTimeIso: '2026-11-10T09:32:00+05:30',
          latitude: 22.5726,
          longitude: 88.1872,
          gpsAccuracyMeters: 15,
          isMockLocation: false,
        },
        {
          clientOfflineId: offlineId2,
          punchTimeIso: '2026-11-10T18:45:00+05:30',
          latitude: 22.5726,
          longitude: 88.1872,
          gpsAccuracyMeters: 18,
          isMockLocation: false,
        },
      ],
    };
    const sync1 = await app.inject({
      method: 'POST',
      url: '/api/v1/attendance/offline-sync',
      headers: { authorization: `Bearer ${empToken}` },
      payload: syncPayload,
    });
    expect(sync1.statusCode).toBe(200);
    expect(sync1.json().data.results.every((r: any) => r.status === 'SYNCED')).toBe(true);

    // Replay same offline sync
    await app.inject({
      method: 'POST',
      url: '/api/v1/attendance/offline-sync',
      headers: { authorization: `Bearer ${empToken}` },
      payload: syncPayload,
    });
    const punchesOnDay = await attendanceStore.listPunchesForDate(empId, '2026-11-10');
    expect(punchesOnDay).toHaveLength(2); // Zero duplicates!

    // 3. Correction request & Manager approval
    const corrRes = await app.inject({
      method: 'POST',
      url: '/api/v1/attendance/corrections',
      headers: { authorization: `Bearer ${empToken}` },
      payload: {
        attendanceDate: '2026-11-11',
        requestedInIso: '2026-11-11T09:30:00+05:30',
        requestedOutIso: '2026-11-11T18:30:00+05:30',
        reason: 'Biometric scanner was offline at morning shift',
      },
    });
    expect(corrRes.statusCode).toBe(201);
    const corrId = corrRes.json().data.id;

    const approveRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/attendance/corrections/${corrId}/review`,
      headers: { authorization: `Bearer ${mgrToken}` },
      payload: { decision: 'APPROVED' },
    });
    expect(approveRes.statusCode).toBe(200);
    const daily11 = await attendanceStore.getDailyAttendance(empId, '2026-11-11');
    expect(daily11?.status).toBe(AttendanceStatus.PRESENT);
    expect(daily11?.isRegularized).toBe(true);
  });

  it('runs payroll, hides draft payslips from employee, locks month, and blocks subsequent manual attendance edits', async () => {
    // Configure salary structure for Ramesh
    const salRes = await app.inject({
      method: 'POST',
      url: '/api/v1/payroll/salary-structure',
      headers: { authorization: `Bearer ${hrToken}` },
      payload: {
        employeeId: empId,
        effectiveFrom: '2026-01-01',
        monthlyCtcPaise: rupeesToPaise(18_500),
        basicPaise: rupeesToPaise(10_000),
        hraPaise: rupeesToPaise(5_000),
        conveyancePaise: rupeesToPaise(1_600),
        specialAllowancePaise: rupeesToPaise(1_900),
      },
    });
    expect(salRes.statusCode).toBe(201);

    // Run November 2026 payroll
    const runRes = await app.inject({
      method: 'POST',
      url: '/api/v1/payroll/runs',
      headers: {
        authorization: `Bearer ${hrToken}`,
        'idempotency-key': crypto.randomUUID(),
      },
      payload: { year: 2026, month: 11 },
    });
    expect(runRes.statusCode).toBe(201);
    const runId = runRes.json().data.run.id;

    // While in REVIEW, employee cannot see payslip yet
    const myDraft = await app.inject({
      method: 'GET',
      url: '/api/v1/payroll/my-payslips',
      headers: { authorization: `Bearer ${empToken}` },
    });
    expect(myDraft.json().data).toHaveLength(0);

    // Lock payroll
    const lockRes = await app.inject({
      method: 'POST',
      url: `/api/v1/payroll/runs/${runId}/lock`,
      headers: { authorization: `Bearer ${hrToken}` },
    });
    expect(lockRes.statusCode).toBe(200);
    expect(lockRes.json().data.status).toBe('LOCKED');

    // Now employee sees locked payslip
    const myLocked = await app.inject({
      method: 'GET',
      url: '/api/v1/payroll/my-payslips',
      headers: { authorization: `Bearer ${empToken}` },
    });
    expect(myLocked.json().data).toHaveLength(1);
    expect(myLocked.json().data[0].netPayPaise).toBeGreaterThan(0);

    // Manual attendance override on Nov 2026 must now fail with PAYROLL_PERIOD_LOCKED
    const manualBlocked = await app.inject({
      method: 'POST',
      url: '/api/v1/attendance/manual',
      headers: { authorization: `Bearer ${hrToken}` },
      payload: {
        employeeId: empId,
        attendanceDate: '2026-11-12',
        status: AttendanceStatus.ABSENT,
        remarks: 'Late correction attempt after lock',
      },
    });
    expect(manualBlocked.statusCode).toBe(409);
    expect(manualBlocked.json().error.code).toBe('PAYROLL_PERIOD_LOCKED');

    // Mark Paid & verify dashboards
    const paidRes = await app.inject({
      method: 'POST',
      url: `/api/v1/payroll/runs/${runId}/mark-paid`,
      headers: { authorization: `Bearer ${hrToken}` },
      payload: { paymentReference: 'NEFT-SKC-202611-001' },
    });
    expect(paidRes.statusCode).toBe(200);
    expect(paidRes.json().data.status).toBe('PAID');

    const hrDash = await app.inject({
      method: 'GET',
      url: '/api/v1/dashboard/hr',
      headers: { authorization: `Bearer ${hrToken}` },
    });
    expect(hrDash.statusCode).toBe(200);
    expect(hrDash.json().data.totalEmployees).toBe(2);
    expect(hrDash.json().data.latestPayrollRun.status).toBe('PAID');
  });
});
