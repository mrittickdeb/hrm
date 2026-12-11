import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AnnouncementCategory,
  EssRequestCategory,
  EssRequestStatus,
  Role,
  TaskPriority,
  TaskStatus,
} from '@sukhochaya/shared';
import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { InMemoryAuthStore } from '../src/modules/auth/auth.store.js';
import { InMemoryAuditStore } from '../src/modules/audit/audit.store.js';
import { InMemoryEmployeeStore } from '../src/modules/employees/employees.store.js';
import { InMemoryAttendanceStore } from '../src/modules/attendance/attendance.store.js';
import { InMemoryPayrollStore } from '../src/modules/payroll/payroll.store.js';
import { InMemoryTaskStore } from '../src/modules/tasks/tasks.store.js';
import { InMemoryEssStore } from '../src/modules/ess/ess.store.js';
import { InMemoryNotificationStore } from '../src/modules/notifications/notifications.store.js';
import { dispatchDueTaskReminders } from '../src/modules/tasks/tasks.reminder.js';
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

describe('Phase 3 Integration: Tasks & Reminders, ESS Helpdesk, Notifications & Circulars', () => {
  const env = loadEnv({ NODE_ENV: 'test' });
  const authStore = new InMemoryAuthStore();
  const auditStore = new InMemoryAuditStore();
  const employeeStore = new InMemoryEmployeeStore();
  const attendanceStore = new InMemoryAttendanceStore();
  const payrollStore = new InMemoryPayrollStore();
  const taskStore = new InMemoryTaskStore();
  const essStore = new InMemoryEssStore();
  const notificationStore = new InMemoryNotificationStore();
  const scopeResolver = new InMemoryScopeResolver();
  let app: Awaited<ReturnType<typeof buildApp>>;

  let hrToken = '';
  let mgrToken = '';
  let empToken = '';

  beforeAll(async () => {
    const passHash = await hashSecret('Secret@123');
    const seed = (id: string, userId: string, code: string, phone: string, role: Role, dept: string, mgrId: string | null) => {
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
        lastName: 'Member',
        phone,
        email: `${id}@sukhochaya.in`,
        role,
        departmentId: dept,
        designationId: 'desig_1',
        locationId: 'loc_1',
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
    };

    seed('emp_hr', 'u_hr', 'SKC-2026-0001', '+919830000201', Role.HR_ADMIN, 'dept_hr', null);
    seed('emp_mgr', 'u_mgr', 'SKC-2026-0002', '+919830000202', Role.MANAGER, 'dept_prod', null);
    seed('emp_1', 'u_1', 'SKC-2026-0003', '+919830000203', Role.EMPLOYEE, 'dept_prod', 'emp_mgr');
    scopeResolver.setSubordinates('emp_mgr', ['emp_1']);

    app = await buildApp({
      env,
      authStore,
      auditStore,
      employeeStore,
      attendanceStore,
      payrollStore,
      taskStore,
      essStore,
      notificationStore,
      scopeResolver,
      fileUrlSigner: new FakeFileSigner(),
    });
    await app.ready();

    hrToken = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { identifier: '+919830000201', password: 'Secret@123', deviceId: 'dev_hr' },
      })
    ).json().data.accessToken;
    mgrToken = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { identifier: '+919830000202', password: 'Secret@123', deviceId: 'dev_mgr' },
      })
    ).json().data.accessToken;
    empToken = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { identifier: '+919830000203', password: 'Secret@123', deviceId: 'dev_e1' },
      })
    ).json().data.accessToken;
  });

  afterAll(async () => {
    await app.close();
  });

  it('creates tasks, triggers assignment notification, sends idempotent 24h deadline reminders, and tracks completion', async () => {
    const dueSoon = new Date(Date.now() + 6 * 3_600_000).toISOString();
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/tasks',
      headers: { authorization: `Bearer ${mgrToken}` },
      payload: {
        title: 'Inspect Packaging Conveyor Belt B',
        description: 'Check tension and lubricate bearings before evening shift',
        assigneeId: 'emp_1',
        priority: TaskPriority.HIGH,
        dueDateIso: dueSoon,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const taskId = createRes.json().data.id;

    // Assignee got assignment notification
    const inbox1 = await app.inject({
      method: 'GET',
      url: '/api/v1/notifications',
      headers: { authorization: `Bearer ${empToken}` },
    });
    expect(inbox1.json().data.unreadCount).toBe(1);

    // Reminder job dispatches once and never duplicates
    const rem1 = await dispatchDueTaskReminders({ taskStore, employeeStore, notificationStore });
    expect(rem1.dispatchedCount).toBe(1);
    const rem2 = await dispatchDueTaskReminders({ taskStore, employeeStore, notificationStore });
    expect(rem2.dispatchedCount).toBe(0);

    // Assignee comments and marks COMPLETED
    const cmtRes = await app.inject({
      method: 'POST',
      url: `/api/v1/tasks/${taskId}/comments`,
      headers: { authorization: `Bearer ${empToken}` },
      payload: { body: 'Belt tension calibrated and verified.' },
    });
    expect(cmtRes.statusCode).toBe(201);

    const completeRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/tasks/${taskId}/status`,
      headers: { authorization: `Bearer ${empToken}` },
      payload: { status: TaskStatus.COMPLETED },
    });
    expect(completeRes.statusCode).toBe(200);
    expect(completeRes.json().data.progressPct).toBe(100);
    expect(completeRes.json().data.completedAt).not.toBeNull();

    const reportRes = await app.inject({
      method: 'GET',
      url: '/api/v1/tasks/reports/completion',
      headers: { authorization: `Bearer ${mgrToken}` },
    });
    expect(reportRes.json().data.completed).toBe(1);
    expect(reportRes.json().data.completionRatePct).toBe(100);
  });

  it('handles ESS requests, HR resolution with safe profile update, and re-resolution block', async () => {
    const essCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/ess/requests',
      headers: { authorization: `Bearer ${empToken}` },
      payload: {
        category: EssRequestCategory.PROFILE_UPDATE,
        subject: 'Disable mobile punch for gate-biometric-only test',
        payloadJson: { allowMobilePunch: false },
      },
    });
    expect(essCreate.statusCode).toBe(201);
    const essId = essCreate.json().data.id;

    // Employee cannot resolve own ESS request
    const empForbidden = await app.inject({
      method: 'PATCH',
      url: `/api/v1/ess/requests/${essId}/resolve`,
      headers: { authorization: `Bearer ${empToken}` },
      payload: { status: EssRequestStatus.RESOLVED, resolutionNote: 'Self-approve attempt' },
    });
    expect(empForbidden.statusCode).toBe(403);

    // HR resolves and applies permitted change
    const hrResolve = await app.inject({
      method: 'PATCH',
      url: `/api/v1/ess/requests/${essId}/resolve`,
      headers: { authorization: `Bearer ${hrToken}` },
      payload: {
        status: EssRequestStatus.RESOLVED,
        resolutionNote: 'Approved by HR Operations',
        applyProfileChanges: true,
      },
    });
    expect(hrResolve.statusCode).toBe(200);
    expect(employeeStore.employees.get('emp_1')?.allowMobilePunch).toBe(false);

    // Re-resolving closed request returns 409
    const reopen = await app.inject({
      method: 'PATCH',
      url: `/api/v1/ess/requests/${essId}/resolve`,
      headers: { authorization: `Bearer ${hrToken}` },
      payload: { status: EssRequestStatus.REJECTED, resolutionNote: 'Too late' },
    });
    expect(reopen.statusCode).toBe(409);
  });

  it('publishes targeted HR circulars with acknowledgement receipts and unread notification controls', async () => {
    // Department-targeted circular to dept_prod only
    const annRes = await app.inject({
      method: 'POST',
      url: '/api/v1/announcements',
      headers: { authorization: `Bearer ${hrToken}` },
      payload: {
        title: 'Safety Helmet Mandatory in Packaging Wing',
        body: 'Effective Monday, all operators in Production must wear ISI-certified helmets.',
        category: AnnouncementCategory.HR_CIRCULAR,
        departmentId: 'dept_prod',
        requireAck: true,
      },
    });
    expect(annRes.statusCode).toBe(201);
    const annId = annRes.json().data.id;

    // emp_1 sees circular (hasAcknowledged = false), acknowledges idempotently
    const listBefore = await app.inject({
      method: 'GET',
      url: '/api/v1/announcements',
      headers: { authorization: `Bearer ${empToken}` },
    });
    expect(listBefore.json().data[0].hasAcknowledged).toBe(false);

    const ack1 = await app.inject({
      method: 'POST',
      url: `/api/v1/announcements/${annId}/acknowledge`,
      headers: { authorization: `Bearer ${empToken}` },
    });
    expect(ack1.statusCode).toBe(200);

    // Idempotent duplicate ack doesn't inflate ackCount
    await app.inject({
      method: 'POST',
      url: `/api/v1/announcements/${annId}/acknowledge`,
      headers: { authorization: `Bearer ${empToken}` },
    });

    const listAfter = await app.inject({
      method: 'GET',
      url: '/api/v1/announcements',
      headers: { authorization: `Bearer ${empToken}` },
    });
    expect(listAfter.json().data[0].hasAcknowledged).toBe(true);
    expect(listAfter.json().data[0].ackCount).toBe(1);

    // Mark all notifications read
    const readAll = await app.inject({
      method: 'POST',
      url: '/api/v1/notifications/read-all',
      headers: { authorization: `Bearer ${empToken}` },
    });
    expect(readAll.statusCode).toBe(200);
    expect(readAll.json().data.markedCount).toBeGreaterThanOrEqual(2);

    const inboxAfter = await app.inject({
      method: 'GET',
      url: '/api/v1/notifications',
      headers: { authorization: `Bearer ${empToken}` },
    });
    expect(inboxAfter.json().data.unreadCount).toBe(0);
  });
});
