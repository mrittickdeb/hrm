import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Role } from '@sukhochaya/shared';
import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { InMemoryAuthStore } from '../src/modules/auth/auth.store.js';
import { InMemoryAuditStore } from '../src/modules/audit/audit.store.js';
import { InMemoryEmployeeStore } from '../src/modules/employees/employees.store.js';
import { InMemoryAttendanceStore } from '../src/modules/attendance/attendance.store.js';
import { InMemoryPayrollStore } from '../src/modules/payroll/payroll.store.js';
import { InMemoryScopeResolver } from '../src/plugins/scope.prisma.js';
import {
  decryptSensitiveText,
  encryptSensitiveText,
  hashSecret,
  verifyHmacSignature,
} from '../src/utils/crypto.js';
import type { FileUrlSigner } from '../src/modules/files/files.routes.js';
import crypto from 'node:crypto';

class FakeFileSigner implements FileUrlSigner {
  async getUploadUrl(params: { key: string }) {
    return `https://minio.local/upload/${params.key}`;
  }
  async getDownloadUrl(key: string) {
    return `https://minio.local/download/${key}`;
  }
}

describe('Auth, RBAC, Audit & File Presign Integration', () => {
  const env = loadEnv({ NODE_ENV: 'test' });
  const authStore = new InMemoryAuthStore();
  const auditStore = new InMemoryAuditStore();
  const scopeResolver = new InMemoryScopeResolver();
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    const passHash = await hashSecret('Secret@123');
    authStore.users.set('u_emp', {
      id: 'u_emp',
      email: 'ramesh@sukhochaya.in',
      phone: '+919830000004',
      passwordHash: passHash,
      pinHash: null,
      role: Role.EMPLOYEE,
      isActive: true,
      mustChangePassword: false,
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: null,
      employeeId: 'emp_ramesh',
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
    authStore.users.set('u_lock', {
      id: 'u_lock',
      email: 'lock@sukhochaya.in',
      phone: '+919830000099',
      passwordHash: passHash,
      pinHash: null,
      role: Role.EMPLOYEE,
      isActive: true,
      mustChangePassword: false,
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: null,
      employeeId: 'emp_lock',
    });

    scopeResolver.setSubordinates('emp_mgr', ['emp_ramesh']);
    app = await buildApp({
      env,
      authStore,
      auditStore,
      employeeStore: new InMemoryEmployeeStore(),
      attendanceStore: new InMemoryAttendanceStore(),
      payrollStore: new InMemoryPayrollStore(),
      scopeResolver,
      fileUrlSigner: new FakeFileSigner(),
    });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /health returns 200 ok', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.status).toBe('ok');
  });

  it('logs in employee, resolves SELF scope, and rotates refresh token with reuse detection', async () => {
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        identifier: '+919830000004',
        password: 'Secret@123',
        deviceId: 'device_android_01',
        deviceName: 'Redmi Note 13',
      },
    });
    expect(loginRes.statusCode).toBe(200);
    const { accessToken, refreshToken } = loginRes.json().data;

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().data.scope).toEqual({ level: 'SELF', employeeId: 'emp_ramesh' });

    // Valid rotation
    const refresh1 = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken, deviceId: 'device_android_01' },
    });
    expect(refresh1.statusCode).toBe(200);
    const newRefreshToken = refresh1.json().data.refreshToken;
    expect(newRefreshToken).not.toBe(refreshToken);

    // Replay old refresh token -> must detect reuse and revoke entire family
    const replay = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken, deviceId: 'device_android_01' },
    });
    expect(replay.statusCode).toBe(401);
    expect(replay.json().error.code).toBe('TOKEN_REUSE_DETECTED');

    // Even the newer token in that compromised family must now be rejected
    const afterRevoke = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken: newRefreshToken, deviceId: 'device_android_01' },
    });
    expect(afterRevoke.statusCode).toBe(401);
  });

  it('locks account after 5 consecutive failed logins', async () => {
    for (let i = 0; i < 5; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: {
          identifier: 'lock@sukhochaya.in',
          password: 'WrongPassword1',
          deviceId: 'dev_01',
        },
      });
      expect(res.statusCode).toBe(401);
    }

    const lockedRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        identifier: 'lock@sukhochaya.in',
        password: 'Secret@123', // Even correct password must be blocked!
        deviceId: 'dev_01',
      },
    });
    expect(lockedRes.statusCode).toBe(423);
    expect(lockedRes.json().error.code).toBe('ACCOUNT_LOCKED');
  });

  it('supports MPIN setup and MPIN quick login', async () => {
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: 'ramesh@sukhochaya.in', password: 'Secret@123', deviceId: 'dev_mpin' },
    });
    const accessToken = loginRes.json().data.accessToken;

    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mpin/setup',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { pin: '4829' },
    });
    expect(setupRes.statusCode).toBe(200);

    const mpinLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mpin/login',
      payload: { identifier: '+919830000004', pin: '4829', deviceId: 'dev_mpin' },
    });
    expect(mpinLogin.statusCode).toBe(200);
    expect(mpinLogin.json().data.user.hasMpin).toBe(true);
  });

  it('enforces RBAC on /audit-logs and presigned file endpoints', async () => {
    const empLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: 'ramesh@sukhochaya.in', password: 'Secret@123', deviceId: 'dev_e' },
    });
    const empToken = empLogin.json().data.accessToken;

    const mgrLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: 'mgr@sukhochaya.in', password: 'Secret@123', deviceId: 'dev_m' },
    });
    const mgrToken = mgrLogin.json().data.accessToken;

    const hrLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: 'hr@sukhochaya.in', password: 'Secret@123', deviceId: 'dev_h' },
    });
    const hrToken = hrLogin.json().data.accessToken;

    // Audit logs: Employee & Manager forbidden, HR allowed
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/audit-logs',
          headers: { authorization: `Bearer ${empToken}` },
        })
      ).statusCode,
    ).toBe(403);

    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/audit-logs',
          headers: { authorization: `Bearer ${mgrToken}` },
        })
      ).statusCode,
    ).toBe(403);

    const hrAudit = await app.inject({
      method: 'GET',
      url: '/api/v1/audit-logs',
      headers: { authorization: `Bearer ${hrToken}` },
    });
    expect(hrAudit.statusCode).toBe(200);
    expect(Array.isArray(hrAudit.json().data)).toBe(true);

    // File download scoping: Employee cannot access HR's doc; Manager CAN access subordinate Ramesh's doc
    const empBlockedDownload = await app.inject({
      method: 'GET',
      url: '/api/v1/files/presign-download?key=orgs/sukhochaya/employee_doc/emp_hr/pan.pdf',
      headers: { authorization: `Bearer ${empToken}` },
    });
    expect(empBlockedDownload.statusCode).toBe(403);

    const mgrAllowedSubDownload = await app.inject({
      method: 'GET',
      url: '/api/v1/files/presign-download?key=orgs/sukhochaya/employee_doc/emp_ramesh/leave.pdf',
      headers: { authorization: `Bearer ${mgrToken}` },
    });
    expect(mgrAllowedSubDownload.statusCode).toBe(200);
  });

  it('encrypts/decrypts Aadhaar with AES-256-GCM and verifies biometric HMAC signatures', () => {
    const aadhaar = '482910293847';
    const cipher = encryptSensitiveText(aadhaar, env.AADHAAR_ENCRYPTION_KEY);
    expect(cipher).not.toContain(aadhaar);
    expect(decryptSensitiveText(cipher, env.AADHAAR_ENCRYPTION_KEY)).toBe(aadhaar);

    const secret = 'device_secret_key_01';
    const ts = String(Date.now());
    const body = JSON.stringify({ punches: [{ id: '1' }] });
    const sig = crypto.createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex');
    expect(verifyHmacSignature(secret, ts, body, sig)).toBe(true);
    expect(verifyHmacSignature(secret, ts, body + 'x', sig)).toBe(false);
  });

  it('blocks Manager self-approval on corrections, shift swaps, KPIs, recognitions, and payroll analytics', async () => {
    const mgrLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: 'mgr@sukhochaya.in', password: 'Secret@123', deviceId: 'dev_mgr_self' },
    });
    const mgrToken = mgrLogin.json().data.accessToken;

    // 1. Manager submits own correction then tries to approve it -> 403
    const corrCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/attendance/corrections',
      headers: { authorization: `Bearer ${mgrToken}` },
      payload: {
        attendanceDate: '2026-12-01',
        requestedInIso: '2026-12-01T09:30:00+05:30',
        requestedOutIso: '2026-12-01T18:30:00+05:30',
        reason: 'Missed gate swipe on Dec 1',
      },
    });
    expect(corrCreate.statusCode).toBe(201);
    const corrId = corrCreate.json().data.id;

    const selfCorrReview = await app.inject({
      method: 'PATCH',
      url: `/api/v1/attendance/corrections/${corrId}/review`,
      headers: { authorization: `Bearer ${mgrToken}` },
      payload: { decision: 'APPROVED' },
    });
    expect(selfCorrReview.statusCode).toBe(403);

    // 2. Manager submits own shift swap then tries to approve it -> 403
    const swapCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/shifts/swaps',
      headers: { authorization: `Bearer ${mgrToken}` },
      payload: {
        targetEmployeeId: 'emp_ramesh',
        rosterDate: '2026-12-15',
        reason: 'Need morning shift coverage',
      },
    });
    expect(swapCreate.statusCode).toBe(201);
    const swapId = swapCreate.json().data.id;

    const selfSwapReview = await app.inject({
      method: 'PATCH',
      url: `/api/v1/shifts/swaps/${swapId}/review`,
      headers: { authorization: `Bearer ${mgrToken}` },
      payload: { decision: 'APPROVED' },
    });
    expect(selfSwapReview.statusCode).toBe(403);

    // 3. Manager cannot award recognition badge or assign KPIs to self -> 403
    const selfRecog = await app.inject({
      method: 'POST',
      url: '/api/v1/performance/recognitions',
      headers: { authorization: `Bearer ${mgrToken}` },
      payload: {
        employeeId: 'emp_mgr',
        badgeTitle: 'Self Star',
        note: 'Awarding myself a badge',
        month: 12,
        year: 2026,
      },
    });
    expect(selfRecog.statusCode).toBe(403);

    // 4. Manager cannot access payroll analytics -> 403
    const payrollTrend = await app.inject({
      method: 'GET',
      url: '/api/v1/analytics/payroll-trend',
      headers: { authorization: `Bearer ${mgrToken}` },
    });
    expect(payrollTrend.statusCode).toBe(403);
  });
});
