import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AttendanceStatus, LeaveCode, Role } from '@sukhochaya/shared';
import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { InMemoryAuthStore } from '../src/modules/auth/auth.store.js';
import { InMemoryAuditStore } from '../src/modules/audit/audit.store.js';
import { InMemoryEmployeeStore } from '../src/modules/employees/employees.store.js';
import { InMemoryAttendanceStore } from '../src/modules/attendance/attendance.store.js';
import { InMemoryPayrollStore } from '../src/modules/payroll/payroll.store.js';
import { InMemoryLeaveStore } from '../src/modules/leaves/leave.store.js';
import { InMemoryShiftStore } from '../src/modules/shifts/shift.store.js';
import { InMemoryPerformanceStore } from '../src/modules/performance/performance.store.js';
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

describe('Phase 2 Integration: Leave (Sandwich & Race), Shifts (Rotation & Swap), Performance (KPI & Rating)', () => {
  const env = loadEnv({ NODE_ENV: 'test' });
  const authStore = new InMemoryAuthStore();
  const auditStore = new InMemoryAuditStore();
  const employeeStore = new InMemoryEmployeeStore();
  const attendanceStore = new InMemoryAttendanceStore();
  const payrollStore = new InMemoryPayrollStore();
  const leaveStore = new InMemoryLeaveStore();
  const shiftStore = new InMemoryShiftStore();
  const performanceStore = new InMemoryPerformanceStore();
  const scopeResolver = new InMemoryScopeResolver();
  let app: Awaited<ReturnType<typeof buildApp>>;

  let mgrToken = '';
  let emp1Token = '';
  let emp2Token = '';

  beforeAll(async () => {
    const passHash = await hashSecret('Secret@123');

    const seedEmp = (id: string, userId: string, code: string, phone: string, role: Role, mgrId: string | null) => {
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
        lastName: 'User',
        phone,
        email: `${id}@sukhochaya.in`,
        role,
        departmentId: 'dept_prod',
        designationId: 'desig_op',
        locationId: 'loc_plant1',
        managerId: mgrId,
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
        isEsicApplicable: false,
        isPtApplicable: true,
        taxRegime: 'NEW',
        isOvertimeEligible: true,
        allowMobilePunch: true,
        deletedAt: null,
      });
      leaveStore.employeeDepartments.set(id, 'dept_prod');
    };

    seedEmp('emp_mgr', 'u_mgr', 'SKC-2026-0001', '+919830000101', Role.MANAGER, null);
    seedEmp('emp_1', 'u_1', 'SKC-2026-0002', '+919830000102', Role.EMPLOYEE, 'emp_mgr');
    seedEmp('emp_2', 'u_2', 'SKC-2026-0003', '+919830000103', Role.EMPLOYEE, 'emp_mgr');
    scopeResolver.setSubordinates('emp_mgr', ['emp_1', 'emp_2']);

    // Balance: emp_1 has 3.0 CL; emp_mgr has 5.0 CL; emp_2 has 5.0 CL
    leaveStore.balances.set('emp_1:2026:CL', {
      id: 'bal_1',
      employeeId: 'emp_1',
      year: 2026,
      leaveCode: LeaveCode.CL,
      opening: 3,
      accrued: 0,
      used: 0,
      pending: 0,
      lapsed: 0,
    });
    leaveStore.balances.set('emp_2:2026:CL', {
      id: 'bal_2',
      employeeId: 'emp_2',
      year: 2026,
      leaveCode: LeaveCode.CL,
      opening: 5,
      accrued: 0,
      used: 0,
      pending: 0,
      lapsed: 0,
    });
    leaveStore.balances.set('emp_mgr:2026:CL', {
      id: 'bal_m',
      employeeId: 'emp_mgr',
      year: 2026,
      leaveCode: LeaveCode.CL,
      opening: 5,
      accrued: 0,
      used: 0,
      pending: 0,
      lapsed: 0,
    });

    app = await buildApp({
      env,
      authStore,
      auditStore,
      employeeStore,
      attendanceStore,
      payrollStore,
      leaveStore,
      shiftStore,
      performanceStore,
      scopeResolver,
      fileUrlSigner: new FakeFileSigner(),
    });
    await app.ready();

    mgrToken = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { identifier: '+919830000101', password: 'Secret@123', deviceId: 'dev_mgr' },
      })
    ).json().data.accessToken;
    emp1Token = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { identifier: '+919830000102', password: 'Secret@123', deviceId: 'dev_e1' },
      })
    ).json().data.accessToken;
    emp2Token = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { identifier: '+919830000103', password: 'Secret@123', deviceId: 'dev_e2' },
      })
    ).json().data.accessToken;
  });

  afterAll(async () => {
    await app.close();
  });

  it('previews sandwich leave, blocks concurrent double-booking, approves into ON_LEAVE, and restores on cancel', async () => {
    // 1. Preview Fri Dec 11 - Mon Dec 14 (Sunday Dec 13 is weekly off -> sandwichDays = 1.0, total = 4.0)
    const previewRes = await app.inject({
      method: 'POST',
      url: '/api/v1/leaves/preview',
      headers: { authorization: `Bearer ${emp1Token}` },
      payload: {
        leaveCode: LeaveCode.CL,
        startDate: '2026-12-11',
        endDate: '2026-12-14',
      },
    });
    expect(previewRes.statusCode).toBe(200);
    expect(previewRes.json().data.sandwichDays).toBe(1);
    expect(previewRes.json().data.totalDays).toBe(4);

    // 2. Concurrent race test: emp_1 (balance = 3.0 CL) sends two simultaneous 2-day requests on non-overlapping dates
    const [r1, r2] = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/api/v1/leaves/requests',
        headers: { authorization: `Bearer ${emp1Token}` },
        payload: {
          leaveCode: LeaveCode.CL,
          startDate: '2026-12-15',
          endDate: '2026-12-16',
          reason: 'Family function out of station',
        },
      }),
      app.inject({
        method: 'POST',
        url: '/api/v1/leaves/requests',
        headers: { authorization: `Bearer ${emp1Token}` },
        payload: {
          leaveCode: LeaveCode.CL,
          startDate: '2026-12-22',
          endDate: '2026-12-23',
          reason: 'Personal errand travel',
        },
      }),
    ]);

    const statuses = [r1.statusCode, r2.statusCode].sort();
    expect(statuses).toEqual([201, 409]);
    const winnerId = r1.statusCode === 201 ? r1.json().data.id : r2.json().data.id;
    const winnerStart = r1.statusCode === 201 ? '2026-12-15' : '2026-12-22';
    const winnerEnd = r1.statusCode === 201 ? '2026-12-16' : '2026-12-23';

    // 3. Manager approves winner -> AttendanceDaily becomes ON_LEAVE
    const approveRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/leaves/requests/${winnerId}/review`,
      headers: { authorization: `Bearer ${mgrToken}` },
      payload: { decision: 'APPROVED' },
    });
    expect(approveRes.statusCode).toBe(200);
    const att = await attendanceStore.getDailyAttendance('emp_1', winnerStart);
    expect(att?.status).toBe(AttendanceStatus.ON_LEAVE);

    // 4. emp_2 applies overlapping dates -> Manager queue reports deptConcurrentLeaves === 1
    await app.inject({
      method: 'POST',
      url: '/api/v1/leaves/requests',
      headers: { authorization: `Bearer ${emp2Token}` },
      payload: {
        leaveCode: LeaveCode.CL,
        startDate: winnerStart,
        endDate: winnerEnd,
        reason: 'Also travelling on same dates',
      },
    });
    const queue = await app.inject({
      method: 'GET',
      url: '/api/v1/leaves/requests?status=PENDING',
      headers: { authorization: `Bearer ${mgrToken}` },
    });
    expect(queue.json().data[0].deptConcurrentLeaves).toBe(1);

    // 5. Manager cannot approve their own leave
    const mgrSelf = await app.inject({
      method: 'POST',
      url: '/api/v1/leaves/requests',
      headers: { authorization: `Bearer ${mgrToken}` },
      payload: {
        leaveCode: LeaveCode.CL,
        startDate: '2026-12-28',
        endDate: '2026-12-28',
        reason: 'Doctor checkup appointment',
      },
    });
    const selfApprove = await app.inject({
      method: 'PATCH',
      url: `/api/v1/leaves/requests/${mgrSelf.json().data.id}/review`,
      headers: { authorization: `Bearer ${mgrToken}` },
      payload: { decision: 'APPROVED' },
    });
    expect(selfApprove.statusCode).toBe(403);

    // 6. emp_1 cancels approved leave -> 2.0 CL balance restored to 3.0!
    const cancelRes = await app.inject({
      method: 'POST',
      url: `/api/v1/leaves/requests/${winnerId}/cancel`,
      headers: { authorization: `Bearer ${emp1Token}` },
    });
    expect(cancelRes.statusCode).toBe(200);
    const balAfter = await app.inject({
      method: 'GET',
      url: '/api/v1/leaves/balances?year=2026',
      headers: { authorization: `Bearer ${emp1Token}` },
    });
    const clBal = balAfter.json().data.find((b: any) => b.leaveCode === 'CL');
    expect(clBal.available).toBe(3);
  });

  it('assigns rotational shifts and atomically exchanges shifts upon swap approval', async () => {
    const tA = await shiftStore.createTemplate({
      name: 'Morning A',
      code: 'SHIFT-A',
      startTime: '06:00',
      endTime: '14:00',
      isCrossMidnight: false,
      graceLateMinutes: 10,
      graceEarlyMinutes: 10,
      minFullDayMinutes: 420,
      minHalfDayMinutes: 210,
      breakMinutes: 30,
      overtimeThresholdMins: 450,
    });
    const tC = await shiftStore.createTemplate({
      name: 'Night C',
      code: 'SHIFT-C',
      startTime: '22:00',
      endTime: '06:00',
      isCrossMidnight: true,
      graceLateMinutes: 10,
      graceEarlyMinutes: 10,
      minFullDayMinutes: 420,
      minHalfDayMinutes: 210,
      breakMinutes: 30,
      overtimeThresholdMins: 450,
    });

    const assignRes = await app.inject({
      method: 'POST',
      url: '/api/v1/shifts/roster/assign',
      headers: { authorization: `Bearer ${mgrToken}` },
      payload: {
        mode: 'ROTATIONAL',
        employeeIds: ['emp_1', 'emp_2'],
        shiftTemplateIds: [tA.id, tC.id],
        startDate: '2026-12-07',
        endDate: '2026-12-13',
        weeklyOffWeekday: 0,
        rotationDays: 7,
      },
    });
    expect(assignRes.statusCode).toBe(201);
    expect(assignRes.json().data.assignedSlots).toBe(14);

    // emp_1 has Morning A on 2026-12-08, emp_2 has Night C -> swap!
    const swapRes = await app.inject({
      method: 'POST',
      url: '/api/v1/shifts/swaps',
      headers: { authorization: `Bearer ${emp1Token}` },
      payload: {
        targetEmployeeId: 'emp_2',
        rosterDate: '2026-12-08',
        reason: 'Need morning off for bank work, emp_2 agreed to swap',
      },
    });
    expect(swapRes.statusCode).toBe(201);

    const approveSwap = await app.inject({
      method: 'PATCH',
      url: `/api/v1/shifts/swaps/${swapRes.json().data.id}/review`,
      headers: { authorization: `Bearer ${mgrToken}` },
      payload: { decision: 'APPROVED' },
    });
    expect(approveSwap.statusCode).toBe(200);

    const rosterDec8 = await shiftStore.listRoster({
      startDate: '2026-12-08',
      endDate: '2026-12-08',
    });
    expect(rosterDec8.find((r) => r.employeeId === 'emp_1')?.shiftTemplateId).toBe(tC.id);
    expect(rosterDec8.find((r) => r.employeeId === 'emp_2')?.shiftTemplateId).toBe(tA.id);
  });

  it('enforces 100% KPI weights, supports self-update, manager evaluation, acknowledgement, and recognition', async () => {
    // Weights sum to 80 != 100 -> rejected
    const badKpi = await app.inject({
      method: 'POST',
      url: '/api/v1/performance/kpis/assign',
      headers: { authorization: `Bearer ${mgrToken}` },
      payload: {
        employeeId: 'emp_1',
        cycleYear: 2026,
        cycleMonth: 12,
        kpis: [
          { title: 'Machine Output', weightPercent: 50, targetValue: 1000 },
          { title: 'Zero Defect Rate', weightPercent: 30, targetValue: 99 },
        ],
      },
    });
    expect(badKpi.statusCode).toBe(400);

    // Valid 100% KPIs
    const goodKpi = await app.inject({
      method: 'POST',
      url: '/api/v1/performance/kpis/assign',
      headers: { authorization: `Bearer ${mgrToken}` },
      payload: {
        employeeId: 'emp_1',
        cycleYear: 2026,
        cycleMonth: 12,
        kpis: [
          { title: 'Machine Output', weightPercent: 60, targetValue: 1000 },
          { title: 'Zero Defect Rate', weightPercent: 40, targetValue: 99 },
        ],
      },
    });
    expect(goodKpi.statusCode).toBe(201);
    const kpi1Id = goodKpi.json().data[0].id;

    // Self-update
    const selfUpd = await app.inject({
      method: 'PATCH',
      url: `/api/v1/performance/kpis/${kpi1Id}/self-update`,
      headers: { authorization: `Bearer ${emp1Token}` },
      payload: { achievedValue: 1050, selfScore: 4.5 },
    });
    expect(selfUpd.statusCode).toBe(200);

    // Manager evaluation
    const evalRes = await app.inject({
      method: 'POST',
      url: '/api/v1/performance/evaluations',
      headers: { authorization: `Bearer ${mgrToken}` },
      payload: {
        employeeId: 'emp_1',
        cycleYear: 2026,
        cycleMonth: 12,
        overallRating: 4.6,
        taskScore: 92,
        attendanceScore: 98,
        feedback: 'Consistent floor output with zero safety incidents.',
        kpiScores: [{ kpiAssignmentId: kpi1Id, managerScore: 4.7 }],
      },
    });
    expect(evalRes.statusCode).toBe(201);
    const evalId = evalRes.json().data.id;

    // Employee acknowledgement
    const ackRes = await app.inject({
      method: 'POST',
      url: `/api/v1/performance/evaluations/${evalId}/acknowledge`,
      headers: { authorization: `Bearer ${emp1Token}` },
    });
    expect(ackRes.statusCode).toBe(200);
    expect(ackRes.json().data.status).toBe('ACKNOWLEDGED');

    // Recognition badge
    const recRes = await app.inject({
      method: 'POST',
      url: '/api/v1/performance/recognitions',
      headers: { authorization: `Bearer ${mgrToken}` },
      payload: {
        employeeId: 'emp_1',
        badgeTitle: 'Zero-Late Champion',
        note: '100% on-time arrival across Morning & Night shifts',
        month: 12,
        year: 2026,
      },
    });
    expect(recRes.statusCode).toBe(201);
  });
});
