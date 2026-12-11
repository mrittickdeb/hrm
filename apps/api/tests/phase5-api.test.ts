import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AttendanceStatus, Role, istDateTimeToUtc } from '@sukhochaya/shared';
import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { InMemoryAuthStore } from '../src/modules/auth/auth.store.js';
import { InMemoryAuditStore } from '../src/modules/audit/audit.store.js';
import { InMemoryEmployeeStore } from '../src/modules/employees/employees.store.js';
import { InMemoryAttendanceStore } from '../src/modules/attendance/attendance.store.js';
import { InMemoryPayrollStore } from '../src/modules/payroll/payroll.store.js';
import { InMemoryBiometricStore } from '../src/modules/biometric/biometric.store.js';
import { RealtimeEventBus } from '../src/modules/realtime/realtime.bus.js';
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

function sign(secret: string, body: unknown, timestampMs = String(Date.now())) {
  const rawBody = JSON.stringify(body);
  const sig = crypto.createHmac('sha256', secret).update(`${timestampMs}.${rawBody}`).digest('hex');
  return { timestampMs, sig };
}

describe('Phase 5 Integration: Biometric HMAC Ingest, Dead-Letter Queue & Live Monitor', () => {
  const env = loadEnv({ NODE_ENV: 'test' });
  const authStore = new InMemoryAuthStore();
  const auditStore = new InMemoryAuditStore();
  const employeeStore = new InMemoryEmployeeStore();
  const attendanceStore = new InMemoryAttendanceStore();
  const payrollStore = new InMemoryPayrollStore();
  const biometricStore = new InMemoryBiometricStore();
  const realtimeBus = new RealtimeEventBus();
  const scopeResolver = new InMemoryScopeResolver();
  let app: Awaited<ReturnType<typeof buildApp>>;

  let hrToken = '';
  let mgrToken = '';
  let deviceSecret = '';

  beforeAll(async () => {
    const passHash = await hashSecret('Secret@123');
    const seed = (id: string, userId: string, code: string, phone: string, role: Role, bioId: string | null) => {
      authStore.users.set(userId, {
        id: userId,
        email: `${id}@sukhochaya.in`,
        phone,
        passwordHash: passHash,
        pinHash: null,
        role,
        isActive: true,
        mustChangePassword: false,
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: null,
        employeeId: id,
      });
      employeeStore.employees.set(id, {
        id,
        employeeCode: code,
        userId,
        firstName: id,
        lastName: 'Worker',
        phone,
        email: `${id}@sukhochaya.in`,
        role,
        departmentId: 'dept_prod',
        designationId: 'desig_op',
        locationId: 'loc_plant1',
        managerId: id === 'emp_1' ? 'emp_mgr' : null,
        workerCategory: 'FACTORY_SHIFT',
        employmentStatus: 'CONFIRMED',
        joiningDate: '2025-01-01',
        exitDate: null,
        biometricUserId: bioId,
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
      if (bioId) biometricStore.biometricUserMap.set(bioId, id);
    };

    seed('emp_hr', 'u_hr', 'SKC-2026-0001', '+919830000401', Role.HR_ADMIN, null);
    seed('emp_mgr', 'u_mgr', 'SKC-2026-0002', '+919830000402', Role.MANAGER, null);
    seed('emp_1', 'u_1', 'SKC-2026-0003', '+919830000403', Role.EMPLOYEE, '1004');
    seed('emp_2', 'u_2', 'SKC-2026-0004', '+919830000404', Role.EMPLOYEE, null); // Unmapped initially!
    scopeResolver.setSubordinates('emp_mgr', ['emp_1']);

    app = await buildApp({
      env,
      authStore,
      auditStore,
      employeeStore,
      attendanceStore,
      payrollStore,
      biometricStore,
      realtimeBus,
      scopeResolver,
      fileUrlSigner: new FakeFileSigner(),
    });
    await app.ready();

    hrToken = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { identifier: '+919830000401', password: 'Secret@123', deviceId: 'dev_hr' },
      })
    ).json().data.accessToken;
    mgrToken = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { identifier: '+919830000402', password: 'Secret@123', deviceId: 'dev_mgr' },
      })
    ).json().data.accessToken;

    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/biometric/devices',
      headers: { authorization: `Bearer ${hrToken}` },
      payload: { deviceCode: 'GATE-01', name: 'Main Gate eSSL X990', locationId: 'loc_plant1' },
    });
    expect(reg.statusCode).toBe(201);
    deviceSecret = reg.json().data.plainSecret;
  });

  afterAll(async () => {
    await app.close();
  });

  it('rejects expired timestamps and tampered HMAC signatures', async () => {
    const payload = {
      punches: [
        {
          externalPunchId: 'ext_bad_1',
          biometricUserId: '1004',
          punchTimeIso: '2026-12-11T09:30:00+05:30',
        },
      ],
    };

    const expiredTs = String(Date.now() - 10 * 60_000); // 10 minutes old
    const expiredSig = sign(deviceSecret, payload, expiredTs);
    const expiredRes = await app.inject({
      method: 'POST',
      url: '/api/v1/biometric/ingest',
      headers: {
        'x-device-code': 'GATE-01',
        'x-timestamp': expiredSig.timestampMs,
        'x-signature': expiredSig.sig,
      },
      payload,
    });
    expect(expiredRes.statusCode).toBe(401);

    const validTsSig = sign('wrong_secret', payload);
    const badSigRes = await app.inject({
      method: 'POST',
      url: '/api/v1/biometric/ingest',
      headers: {
        'x-device-code': 'GATE-01',
        'x-timestamp': validTsSig.timestampMs,
        'x-signature': validTsSig.sig,
      },
      payload,
    });
    expect(badSigRes.statusCode).toBe(401);
  });

  it('ingests signed batches, deduplicates externalPunchId, queues unmapped IDs, and replays upon HR mapping', async () => {
    const events: string[] = [];
    const unsub = realtimeBus.subscribe((ev) => events.push(ev.type));

    const batch = {
      punches: [
        {
          externalPunchId: 'e1_in',
          biometricUserId: '1004',
          punchTimeIso: istDateTimeToUtc('2026-12-10', '09:30').toISOString(),
        },
        {
          externalPunchId: 'e1_out',
          biometricUserId: '1004',
          punchTimeIso: istDateTimeToUtc('2026-12-10', '18:35').toISOString(),
        },
        {
          externalPunchId: 'e2_in',
          biometricUserId: '9999', // Unmapped!
          punchTimeIso: istDateTimeToUtc('2026-12-10', '09:35').toISOString(),
        },
        {
          externalPunchId: 'e2_out',
          biometricUserId: '9999', // Unmapped!
          punchTimeIso: istDateTimeToUtc('2026-12-10', '18:40').toISOString(),
        },
      ],
      syncCursor: 'cur_20261210',
    };

    const { timestampMs, sig } = sign(deviceSecret, batch);
    const ingestRes = await app.inject({
      method: 'POST',
      url: '/api/v1/biometric/ingest',
      headers: {
        'x-device-code': 'GATE-01',
        'x-timestamp': timestampMs,
        'x-signature': sig,
      },
      payload: batch,
    });
    expect(ingestRes.statusCode).toBe(200);
    expect(ingestRes.json().data).toEqual({
      ingested: 2,
      duplicates: 0,
      unmapped: 2,
      locked: 0,
    });
    expect(events).toContain('attendance.punch');
    expect(events).toContain('biometric.unmapped');

    // Re-ingest same mapped punches -> counted as duplicates, zero duplication
    const retry = sign(deviceSecret, { punches: batch.punches.slice(0, 2) });
    const dupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/biometric/ingest',
      headers: {
        'x-device-code': 'GATE-01',
        'x-timestamp': retry.timestampMs,
        'x-signature': retry.sig,
      },
      payload: { punches: batch.punches.slice(0, 2) },
    });
    expect(dupRes.json().data.duplicates).toBe(2);

    // Check unmapped dead-letter queue
    const unmappedList = await app.inject({
      method: 'GET',
      url: '/api/v1/biometric/unmapped',
      headers: { authorization: `Bearer ${hrToken}` },
    });
    expect(unmappedList.json().data).toHaveLength(2);

    // HR maps badge 9999 -> emp_2 -> automatically replays both punches into AttendanceDaily!
    const mapRes = await app.inject({
      method: 'POST',
      url: '/api/v1/biometric/unmapped/9999/map',
      headers: { authorization: `Bearer ${hrToken}` },
      payload: { employeeId: 'emp_2' },
    });
    expect(mapRes.statusCode).toBe(200);
    expect(mapRes.json().data.replayedCount).toBe(2);

    const emp2Daily = await attendanceStore.getDailyAttendance('emp_2', '2026-12-10');
    expect(emp2Daily?.status).toBe(AttendanceStatus.PRESENT);

    // Live Monitor respects Manager vs HR scope
    const mgrMon = await app.inject({
      method: 'GET',
      url: '/api/v1/attendance/live-monitor',
      headers: { authorization: `Bearer ${mgrToken}` },
    });
    expect(mgrMon.statusCode).toBe(200);
    expect(mgrMon.json().data.entries.map((e: any) => e.employeeId).sort()).toEqual([
      'emp_1',
      'emp_mgr',
    ]);

    const hrMon = await app.inject({
      method: 'GET',
      url: '/api/v1/attendance/live-monitor',
      headers: { authorization: `Bearer ${hrToken}` },
    });
    expect(hrMon.json().data.entries).toHaveLength(4);

    unsub();
  });
});
