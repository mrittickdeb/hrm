import { Redis } from 'ioredis';
import { loadEnv } from './config/env.js';
import { createPrismaClient } from './config/prisma.js';
import { buildApp } from './app.js';
import { PrismaAuthStore } from './modules/auth/auth.store.js';
import { PrismaAuditStore } from './modules/audit/audit.store.js';
import { PrismaEmployeeStore } from './modules/employees/employees.store.js';
import { PrismaOrgMetadataStore } from './modules/employees/org.routes.js';
import { PrismaAttendanceStore } from './modules/attendance/attendance.store.js';
import { PrismaPayrollStore } from './modules/payroll/payroll.store.js';
import { PrismaLeaveStore } from './modules/leaves/leave.store.js';
import { PrismaShiftStore } from './modules/shifts/shift.store.js';
import { PrismaPerformanceStore } from './modules/performance/performance.store.js';
import { PrismaTaskStore } from './modules/tasks/tasks.store.js';
import { PrismaEssStore } from './modules/ess/ess.store.js';
import { PrismaNotificationStore } from './modules/notifications/notifications.store.js';
import { PrismaRecruitmentStore } from './modules/recruitment/recruitment.store.js';
import { PrismaReportStore } from './modules/reports/reports.store.js';
import { PrismaBiometricStore } from './modules/biometric/biometric.store.js';
import { RealtimeEventBus } from './modules/realtime/realtime.bus.js';
import { PrismaScopeResolver } from './plugins/scope.prisma.js';
import { RedisIdempotencyStore } from './plugins/idempotency.redis.js';
import { startBackgroundWorkers } from './jobs/workers.js';
import { S3FileUrlSigner } from './modules/files/files.routes.js';

async function main() {
  const env = loadEnv();
  const prisma = createPrismaClient(env.DATABASE_URL);
  const redis = env.REDIS_URL ? new Redis(env.REDIS_URL, { maxRetriesPerRequest: null }) : null;

  const employeeStore = new PrismaEmployeeStore(prisma);
  const taskStore = new PrismaTaskStore(prisma);
  const notificationStore = new PrismaNotificationStore(prisma);
  const leaveStore = new PrismaLeaveStore(prisma);
  const shiftStore = new PrismaShiftStore(prisma);
  const performanceStore = new PrismaPerformanceStore(prisma);

  const workers = redis
    ? startBackgroundWorkers({
        connection: redis,
        taskStore,
        employeeStore,
        notificationStore,
      })
    : null;

  const app = await buildApp({
    env,
    authStore: new PrismaAuthStore(prisma),
    auditStore: new PrismaAuditStore(prisma),
    employeeStore,
    orgStore: new PrismaOrgMetadataStore(prisma),
    attendanceStore: new PrismaAttendanceStore(prisma),
    payrollStore: new PrismaPayrollStore(prisma),
    leaveStore,
    shiftStore,
    performanceStore,
    taskStore,
    essStore: new PrismaEssStore(prisma),
    notificationStore,
    recruitmentStore: new PrismaRecruitmentStore(prisma),
    reportStore: new PrismaReportStore(prisma),
    biometricStore: new PrismaBiometricStore(prisma, env.AADHAAR_ENCRYPTION_KEY),
    realtimeBus: new RealtimeEventBus(),
    scopeResolver: new PrismaScopeResolver(prisma),
    fileUrlSigner: new S3FileUrlSigner(env),
    idempotencyStore: redis ? new RedisIdempotencyStore(redis) : undefined,
  });

  const shutdown = async () => {
    await app.close();
    if (workers) await workers.close();
    if (redis) await redis.quit();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await app.listen({ port: env.PORT, host: '0.0.0.0' });
}

main().catch((err) => {
  console.error('Failed to start Sukhochaya HRMS API:', err);
  process.exit(1);
});
