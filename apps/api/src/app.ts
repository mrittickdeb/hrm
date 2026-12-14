import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import { ErrorCode } from '@sukhochaya/shared';
import type { AppEnv } from './config/env.js';
import { AppError } from './utils/errors.js';
import { createAuthenticateHook, generateRequestId, type ScopeResolver } from './plugins/auth.js';
import { InMemoryIdempotencyStore, type IdempotencyStore } from './plugins/idempotency.js';
import type { AuthStore } from './modules/auth/auth.store.js';
import type { AuditStore } from './modules/audit/audit.store.js';
import type { EmployeeStore } from './modules/employees/employees.store.js';
import type { AttendanceStore } from './modules/attendance/attendance.store.js';
import type { PayrollStore } from './modules/payroll/payroll.store.js';
import { InMemoryLeaveStore, type LeaveStore } from './modules/leaves/leave.store.js';
import { InMemoryShiftStore, type ShiftStore } from './modules/shifts/shift.store.js';
import {
  InMemoryPerformanceStore,
  type PerformanceStore,
} from './modules/performance/performance.store.js';
import { InMemoryTaskStore, type TaskStore } from './modules/tasks/tasks.store.js';
import { InMemoryEssStore, type EssStore } from './modules/ess/ess.store.js';
import {
  InMemoryNotificationStore,
  type NotificationStore,
} from './modules/notifications/notifications.store.js';
import {
  InMemoryRecruitmentStore,
  type RecruitmentStore,
} from './modules/recruitment/recruitment.store.js';
import { InMemoryReportStore, type ReportStore } from './modules/reports/reports.store.js';
import {
  InMemoryBiometricStore,
  type BiometricStore,
} from './modules/biometric/biometric.store.js';
import { RealtimeEventBus } from './modules/realtime/realtime.bus.js';
import { registerAuthRoutes } from './modules/auth/auth.routes.js';
import { registerAuditRoutes } from './modules/audit/audit.routes.js';
import { registerFileRoutes, type FileUrlSigner } from './modules/files/files.routes.js';
import { registerEmployeeRoutes } from './modules/employees/employees.routes.js';
import {
  InMemoryOrgMetadataStore,
  registerOrgRoutes,
  type OrgMetadataStore,
} from './modules/employees/org.routes.js';
import { registerAttendanceRoutes } from './modules/attendance/attendance.routes.js';
import { registerPayrollRoutes } from './modules/payroll/payroll.routes.js';
import { registerDashboardRoutes } from './modules/dashboard/dashboard.routes.js';
import { registerLeaveRoutes } from './modules/leaves/leave.routes.js';
import { registerShiftRoutes } from './modules/shifts/shift.routes.js';
import { registerPerformanceRoutes } from './modules/performance/performance.routes.js';
import { registerTaskRoutes } from './modules/tasks/tasks.routes.js';
import { registerEssRoutes } from './modules/ess/ess.routes.js';
import { registerNotificationRoutes } from './modules/notifications/notifications.routes.js';
import { registerRecruitmentRoutes } from './modules/recruitment/recruitment.routes.js';
import { registerReportRoutes } from './modules/reports/reports.routes.js';
import { registerBiometricRoutes } from './modules/biometric/biometric.routes.js';
import { registerRealtimeAndMonitorRoutes } from './modules/realtime/realtime.routes.js';

export interface AppDependencies {
  env: AppEnv;
  authStore: AuthStore;
  auditStore: AuditStore;
  employeeStore: EmployeeStore;
  attendanceStore: AttendanceStore;
  payrollStore: PayrollStore;
  leaveStore?: LeaveStore;
  shiftStore?: ShiftStore;
  performanceStore?: PerformanceStore;
  taskStore?: TaskStore;
  essStore?: EssStore;
  notificationStore?: NotificationStore;
  recruitmentStore?: RecruitmentStore;
  reportStore?: ReportStore;
  biometricStore?: BiometricStore;
  realtimeBus?: RealtimeEventBus;
  orgStore?: OrgMetadataStore;
  scopeResolver: ScopeResolver;
  fileUrlSigner: FileUrlSigner;
  idempotencyStore?: IdempotencyStore;
}

export async function buildApp(deps: AppDependencies) {
  const app = Fastify({
    logger:
      deps.env.NODE_ENV === 'test'
        ? false
        : {
            level: deps.env.NODE_ENV === 'production' ? 'info' : 'debug',
            redact: [
              'req.headers.authorization',
              'req.body.password',
              'req.body.pin',
              'req.body.currentPassword',
              'req.body.newPassword',
            ],
          },
  });

  await app.register(helmet);
  await app.register(cors, {
    origin: deps.env.CORS_ORIGINS.split(',').map((s) => s.trim()),
    credentials: true,
  });
  await app.register(rateLimit, {
    max: deps.env.NODE_ENV === 'test' ? 1000 : 120,
    timeWindow: '1 minute',
  });
  await app.register(jwt, {
    secret: deps.env.JWT_ACCESS_SECRET,
  });

  const idempotencyStore = deps.idempotencyStore ?? new InMemoryIdempotencyStore();

  app.addHook('onRequest', async (request) => {
    request.requestId = generateRequestId();
  });

  app.addHook('onSend', async (request, reply, payload) => {
    const meta = (
      request as typeof request & {
        _idempotencyMeta?: { scopedKey: string; bodyHash: string; ttlSeconds: number };
      }
    )._idempotencyMeta;
    if (meta && reply.statusCode < 500 && typeof payload === 'string') {
      try {
        await idempotencyStore.set(
          meta.scopedKey,
          {
            statusCode: reply.statusCode,
            bodyHash: meta.bodyHash,
            responseJson: JSON.parse(payload),
          },
          meta.ttlSeconds,
        );
      } catch {
        // Ignore non-JSON payloads
      }
    }
    return payload;
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        success: false,
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
        },
        requestId: request.requestId,
      });
    }

    const statusCode = (error as { statusCode?: number }).statusCode;
    if (statusCode === 429) {
      return reply.status(429).send({
        success: false,
        error: {
          code: ErrorCode.CONFLICT,
          message: 'Too many requests, please slow down.',
        },
        requestId: request.requestId,
      });
    }

    if (typeof statusCode === 'number' && statusCode >= 400 && statusCode < 500) {
      return reply.status(statusCode).send({
        success: false,
        error: {
          code: ErrorCode.VALIDATION_ERROR,
          message: (error instanceof Error ? error.message : null) || 'Bad request',
        },
        requestId: request.requestId,
      });
    }

    if ((error as { code?: string }).code === 'P2002') {
      return reply.status(409).send({
        success: false,
        error: {
          code: ErrorCode.CONFLICT,
          message: 'A record with duplicate unique details (phone, email, or code) already exists.',
        },
        requestId: request.requestId,
      });
    }

    request.log?.error(error);
    return reply.status(500).send({
      success: false,
      error: {
        code: ErrorCode.INTERNAL_ERROR,
        message: 'Internal server error',
      },
      requestId: request.requestId,
    });
  });

  app.get('/health', async (request) => ({
    success: true,
    data: { status: 'ok', service: 'sukhochaya-hrms-api', timestamp: new Date().toISOString() },
    requestId: request.requestId,
  }));

  const authenticate = createAuthenticateHook(deps.scopeResolver);

  const notificationStore = deps.notificationStore ?? new InMemoryNotificationStore();
  const realtimeBus = deps.realtimeBus ?? new RealtimeEventBus();
  const leaveStore = deps.leaveStore ?? new InMemoryLeaveStore();
  const shiftStore = deps.shiftStore ?? new InMemoryShiftStore();
  const performanceStore = deps.performanceStore ?? new InMemoryPerformanceStore();

  await app.register(
    async (v1) => {
      registerAuthRoutes(v1, {
        authStore: deps.authStore,
        auditStore: deps.auditStore,
        authenticate,
      });
      registerAuditRoutes(v1, {
        auditStore: deps.auditStore,
        authenticate,
      });
      registerFileRoutes(v1, {
        signer: deps.fileUrlSigner,
        authenticate,
      });
      registerEmployeeRoutes(v1, {
        employeeStore: deps.employeeStore,
        auditStore: deps.auditStore,
        authenticate,
      });
      registerOrgRoutes(v1, {
        orgStore: deps.orgStore ?? new InMemoryOrgMetadataStore(),
        authenticate,
      });
      registerAttendanceRoutes(v1, {
        attendanceStore: deps.attendanceStore,
        employeeStore: deps.employeeStore,
        auditStore: deps.auditStore,
        idempotencyStore,
        authenticate,
      });
      registerPayrollRoutes(v1, {
        payrollStore: deps.payrollStore,
        employeeStore: deps.employeeStore,
        attendanceStore: deps.attendanceStore,
        auditStore: deps.auditStore,
        idempotencyStore,
        authenticate,
      });
      registerDashboardRoutes(v1, {
        employeeStore: deps.employeeStore,
        attendanceStore: deps.attendanceStore,
        payrollStore: deps.payrollStore,
        leaveStore,
        performanceStore,
        notificationStore,
        authenticate,
      });
      registerLeaveRoutes(v1, {
        leaveStore,
        employeeStore: deps.employeeStore,
        attendanceStore: deps.attendanceStore,
        auditStore: deps.auditStore,
        idempotencyStore,
        authenticate,
      });
      registerShiftRoutes(v1, {
        shiftStore,
        auditStore: deps.auditStore,
        authenticate,
      });
      registerPerformanceRoutes(v1, {
        performanceStore,
        auditStore: deps.auditStore,
        authenticate,
      });
      registerTaskRoutes(v1, {
        taskStore: deps.taskStore ?? new InMemoryTaskStore(),
        employeeStore: deps.employeeStore,
        notificationStore,
        auditStore: deps.auditStore,
        authenticate,
      });
      registerEssRoutes(v1, {
        essStore: deps.essStore ?? new InMemoryEssStore(),
        employeeStore: deps.employeeStore,
        notificationStore,
        auditStore: deps.auditStore,
        authenticate,
      });
      registerNotificationRoutes(v1, {
        notificationStore,
        employeeStore: deps.employeeStore,
        auditStore: deps.auditStore,
        authenticate,
      });
      registerRecruitmentRoutes(v1, {
        recruitmentStore:
          deps.recruitmentStore ??
          new InMemoryRecruitmentStore({
            employeeStore: deps.employeeStore,
            payrollStore: deps.payrollStore,
            leaveStore: deps.leaveStore,
          }),
        auditStore: deps.auditStore,
        authenticate,
      });
      registerReportRoutes(v1, {
        reportStore: deps.reportStore ?? new InMemoryReportStore(),
        employeeStore: deps.employeeStore,
        attendanceStore: deps.attendanceStore,
        payrollStore: deps.payrollStore,
        authenticate,
      });
      registerBiometricRoutes(v1, {
        biometricStore: deps.biometricStore ?? new InMemoryBiometricStore(),
        employeeStore: deps.employeeStore,
        attendanceStore: deps.attendanceStore,
        auditStore: deps.auditStore,
        realtimeBus,
        authenticate,
      });
      registerRealtimeAndMonitorRoutes(v1, {
        realtimeBus,
        employeeStore: deps.employeeStore,
        attendanceStore: deps.attendanceStore,
        authenticate,
      });
    },
    { prefix: '/api/v1' },
  );

  return app;
}
