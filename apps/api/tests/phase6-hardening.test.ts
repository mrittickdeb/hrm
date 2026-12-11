import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Role } from '@sukhochaya/shared';
import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { InMemoryAuthStore } from '../src/modules/auth/auth.store.js';
import { InMemoryAuditStore } from '../src/modules/audit/audit.store.js';
import { InMemoryEmployeeStore } from '../src/modules/employees/employees.store.js';
import { InMemoryOrgMetadataStore } from '../src/modules/employees/org.routes.js';
import { InMemoryAttendanceStore } from '../src/modules/attendance/attendance.store.js';
import { InMemoryPayrollStore } from '../src/modules/payroll/payroll.store.js';
import { dispatchExpoPushBatch } from '../src/modules/notifications/push.dispatcher.js';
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

describe('Phase 6 Production Hardening: Org Master, Push Dispatcher & Idempotency Conflicts', () => {
  const env = loadEnv({ NODE_ENV: 'test' });
  const authStore = new InMemoryAuthStore();
  const auditStore = new InMemoryAuditStore();
  const employeeStore = new InMemoryEmployeeStore();
  const orgStore = new InMemoryOrgMetadataStore();
  const attendanceStore = new InMemoryAttendanceStore();
  const payrollStore = new InMemoryPayrollStore();
  const scopeResolver = new InMemoryScopeResolver();
  let app: Awaited<ReturnType<typeof buildApp>>;

  let hrToken = '';
  let empToken = '';

  beforeAll(async () => {
    const passHash = await hashSecret('Secret@123');
    authStore.users.set('u_hr', {
      id: 'u_hr',
      email: 'hr@sukhochaya.in',
      phone: '+919830000501',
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
    authStore.users.set('u_emp', {
      id: 'u_emp',
      email: 'emp@sukhochaya.in',
      phone: '+919830000502',
      passwordHash: passHash,
      pinHash: null,
      role: Role.EMPLOYEE,
      isActive: true,
      mustChangePassword: false,
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: null,
      employeeId: 'emp_1',
    });
    employeeStore.employees.set('emp_1', {
      id: 'emp_1',
      employeeCode: 'SKC-2026-0001',
      userId: 'u_emp',
      firstName: 'Ramesh',
      lastName: 'Das',
      phone: '+919830000502',
      email: 'emp@sukhochaya.in',
      role: Role.EMPLOYEE,
      departmentId: 'dept_prod',
      designationId: 'desig_op',
      locationId: 'loc_plant1',
      managerId: null,
      workerCategory: 'FACTORY_SHIFT',
      employmentStatus: 'CONFIRMED',
      joiningDate: '2025-01-01',
      exitDate: null,
      biometricUserId: null,
      panNumber: null,
      aadhaarLast4: null,
      uanNumber: null,
      esicNumber: null,
      bankAccountNumber: null,
      bankIfsc: null,
      isPfApplicable: true,
      isPfCappedAt15k: true,
      isEpsEligible: true,
      isEsicApplicable: true,
      isPtApplicable: true,
      taxRegime: 'NEW',
      isOvertimeEligible: true,
      allowMobilePunch: true,
      deletedAt: null,
    });
    employeeStore.locations.set('loc_plant1', {
      id: 'loc_plant1',
      latitude: 22.5726,
      longitude: 88.1872,
      geofenceRadius: 200,
      stateCode: 'WB',
    });

    app = await buildApp({
      env,
      authStore,
      auditStore,
      employeeStore,
      orgStore,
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
        payload: { identifier: '+919830000501', password: 'Secret@123', deviceId: 'dev_hr' },
      })
    ).json().data.accessToken;
    empToken = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { identifier: '+919830000502', password: 'Secret@123', deviceId: 'dev_emp' },
      })
    ).json().data.accessToken;
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns org metadata and enforces HR RBAC on department creation', async () => {
    const metaRes = await app.inject({
      method: 'GET',
      url: '/api/v1/org/metadata',
      headers: { authorization: `Bearer ${empToken}` },
    });
    expect(metaRes.statusCode).toBe(200);
    expect(metaRes.json().data.departments.length).toBeGreaterThanOrEqual(3);

    const empCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/org/departments',
      headers: { authorization: `Bearer ${empToken}` },
      payload: { code: 'QA', name: 'Quality Control' },
    });
    expect(empCreate.statusCode).toBe(403);

    const hrCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/org/departments',
      headers: { authorization: `Bearer ${hrToken}` },
      payload: { code: 'QA', name: 'Quality Control' },
    });
    expect(hrCreate.statusCode).toBe(201);
  });

  it('detects Idempotency-Key reuse with mismatched payload body', async () => {
    const idemKey = crypto.randomUUID();
    const res1 = await app.inject({
      method: 'POST',
      url: '/api/v1/attendance/punch',
      headers: {
        authorization: `Bearer ${empToken}`,
        'idempotency-key': idemKey,
      },
      payload: {
        clientOfflineId: crypto.randomUUID(),
        punchTimeIso: '2026-12-11T09:30:00+05:30',
        latitude: 22.5726,
        longitude: 88.1872,
        gpsAccuracyMeters: 15,
        isMockLocation: false,
      },
    });
    expect(res1.statusCode).toBe(201);

    // Same Idempotency-Key with different payload -> 409 IDEMPOTENCY_CONFLICT
    const res2 = await app.inject({
      method: 'POST',
      url: '/api/v1/attendance/punch',
      headers: {
        authorization: `Bearer ${empToken}`,
        'idempotency-key': idemKey,
      },
      payload: {
        clientOfflineId: crypto.randomUUID(),
        punchTimeIso: '2026-12-11T10:30:00+05:30',
        latitude: 22.5726,
        longitude: 88.1872,
        gpsAccuracyMeters: 15,
        isMockLocation: false,
      },
    });
    expect(res2.statusCode).toBe(409);
    expect(res2.json().error.code).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('batches Expo push notifications in chunks of 100 and cleans up DeviceNotRegistered tokens', async () => {
    const messages = Array.from({ length: 125 }, (_, i) => ({
      expoToken: `ExponentPushToken[token_${i}]`,
      title: 'Payslip Ready',
      body: 'Your salary slip is available.',
    }));
    messages.push({
      expoToken: 'invalid-non-expo-token',
      title: 'Ignored',
      body: 'Should be skipped',
    });

    const batchSizes: number[] = [];
    const cleaned: string[] = [];

    const result = await dispatchExpoPushBatch({
      messages,
      transport: async (batch) => {
        batchSizes.push(batch.length);
        return batch.map((item) =>
          item.to === 'ExponentPushToken[token_5]'
            ? { status: 'error', details: { error: 'DeviceNotRegistered' } }
            : { status: 'ok' },
        );
      },
      onInvalidTokens: async (stale) => {
        cleaned.push(...stale);
      },
    });

    expect(batchSizes).toEqual([100, 25]);
    expect(result.sentCount).toBe(124);
    expect(cleaned).toEqual(['ExponentPushToken[token_5]']);
  });

  it('attaches and verifies employee KYC documents and returns enriched dashboard widgets', async () => {
    const docCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/employees/emp_1/documents',
      headers: { authorization: `Bearer ${hrToken}` },
      payload: {
        docType: 'PAN',
        fileName: 'ramesh_pan.pdf',
        storageKey: 'orgs/sukhochaya/employee_doc/emp_1/pan.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 124500,
      },
    });
    expect(docCreate.statusCode).toBe(201);
    const docId = docCreate.json().data.id;
    expect(docCreate.json().data.isVerified).toBe(false);

    const verifyRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/employees/emp_1/documents/${docId}/verify`,
      headers: { authorization: `Bearer ${hrToken}` },
    });
    expect(verifyRes.statusCode).toBe(200);
    expect(verifyRes.json().data.isVerified).toBe(true);

    const empReadDocs = await app.inject({
      method: 'GET',
      url: '/api/v1/employees/emp_1/documents',
      headers: { authorization: `Bearer ${empToken}` },
    });
    expect(empReadDocs.statusCode).toBe(200);
    expect(empReadDocs.json().data).toHaveLength(1);

    // Enriched dashboards
    const hrDash = await app.inject({
      method: 'GET',
      url: '/api/v1/dashboard/hr',
      headers: { authorization: `Bearer ${hrToken}` },
    });
    expect(hrDash.statusCode).toBe(200);
    expect(hrDash.json().data).toHaveProperty('pendingLeaves');
    expect(hrDash.json().data).toHaveProperty('performanceOverview');
    expect(hrDash.json().data).toHaveProperty('upcomingHolidays');
    expect(hrDash.json().data).toHaveProperty('recentAnnouncements');

    const empDash = await app.inject({
      method: 'GET',
      url: '/api/v1/dashboard/employee',
      headers: { authorization: `Bearer ${empToken}` },
    });
    expect(empDash.statusCode).toBe(200);
    expect(empDash.json().data).toHaveProperty('leaveBalances');
    expect(empDash.json().data).toHaveProperty('recentAnnouncements');

    // GET /attendance/corrections returns scoped correction list
    await app.inject({
      method: 'POST',
      url: '/api/v1/attendance/corrections',
      headers: { authorization: `Bearer ${empToken}` },
      payload: {
        attendanceDate: '2026-12-10',
        requestedInIso: '2026-12-10T09:30:00+05:30',
        requestedOutIso: '2026-12-10T18:30:00+05:30',
        reason: 'Biometric gate power cut',
      },
    });
    const listCorr = await app.inject({
      method: 'GET',
      url: '/api/v1/attendance/corrections',
      headers: { authorization: `Bearer ${empToken}` },
    });
    expect(listCorr.statusCode).toBe(200);
    expect(listCorr.json().data).toHaveLength(1);
  });
});
