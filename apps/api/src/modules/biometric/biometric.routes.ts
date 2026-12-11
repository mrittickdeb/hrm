import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  BiometricDeviceCreateSchema,
  BiometricHeartbeatSchema,
  BiometricIngestBatchSchema,
  MapBiometricUserSchema,
  PunchSource,
  Role,
  addCalendarDays,
  toIstDateString,
} from '@sukhochaya/shared';
import { requireRoles } from '../../plugins/auth.js';
import { verifyHmacSignature } from '../../utils/crypto.js';
import type { AuditStore } from '../audit/audit.store.js';
import type { EmployeeStore } from '../employees/employees.store.js';
import type { AttendanceStore } from '../attendance/attendance.store.js';
import {
  attributePunchToShiftDate,
  computeDailyAttendance,
} from '../attendance/attendance.engine.js';
import type { RealtimeEventBus } from '../realtime/realtime.bus.js';
import type { BiometricStore } from './biometric.store.js';
import { badRequest, notFound, unauthorized } from '../../utils/errors.js';

const MAX_TIMESTAMP_DRIFT_MS = 5 * 60 * 1000;

export function registerBiometricRoutes(
  app: FastifyInstance,
  deps: {
    biometricStore: BiometricStore;
    employeeStore: EmployeeStore;
    attendanceStore: AttendanceStore;
    auditStore: AuditStore;
    realtimeBus: RealtimeEventBus;
    authenticate: (req: any, reply: any) => Promise<void>;
  },
) {
  const {
    biometricStore,
    employeeStore,
    attendanceStore,
    auditStore,
    realtimeBus,
    authenticate,
  } = deps;

  async function verifyDeviceHmac(request: FastifyRequest) {
    const deviceCode = request.headers['x-device-code'];
    const tsHeader = request.headers['x-timestamp'];
    const sigHeader = request.headers['x-signature'];

    if (
      typeof deviceCode !== 'string' ||
      typeof tsHeader !== 'string' ||
      typeof sigHeader !== 'string'
    ) {
      throw unauthorized('Missing biometric device HMAC headers');
    }

    const tsMs = Number(tsHeader);
    if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > MAX_TIMESTAMP_DRIFT_MS) {
      throw unauthorized('Biometric request timestamp expired or invalid');
    }

    const found = await biometricStore.findDeviceWithSecret(deviceCode);
    if (!found) {
      throw unauthorized('Unknown or inactive biometric device');
    }

    const rawBody = JSON.stringify(request.body ?? {});
    const ok = verifyHmacSignature(found.plainSecret, tsHeader, rawBody, sigHeader);
    if (!ok) {
      throw unauthorized('Invalid biometric HMAC signature');
    }

    return found.device;
  }

  async function ingestMappedPunch(params: {
    employeeId: string;
    deviceId: string;
    externalPunchId: string;
    punchTime: Date;
  }): Promise<'INGESTED' | 'DUPLICATE' | 'LOCKED'> {
    if (await biometricStore.existsExternalPunch(params.deviceId, params.externalPunchId)) {
      return 'DUPLICATE';
    }

    const istDate = toIstDateString(params.punchTime);
    const prevDate = addCalendarDays(istDate, -1);
    const prevShift = await attendanceStore.getShiftForEmployeeDate(params.employeeId, prevDate);
    const attendanceDate = attributePunchToShiftDate({
      punchTimeUtc: params.punchTime,
      previousDayShift: prevShift,
    });

    const year = Number(attendanceDate.slice(0, 4));
    const month = Number(attendanceDate.slice(5, 7));
    if (await attendanceStore.isMonthLockedForPayroll(year, month)) {
      return 'LOCKED';
    }

    const emp = await employeeStore.findById(params.employeeId);
    if (!emp) return 'DUPLICATE';

    await biometricStore.saveBiometricRawPunch({
      employeeId: emp.id,
      deviceId: params.deviceId,
      externalPunchId: params.externalPunchId,
      punchTime: params.punchTime,
      isIgnoredDuplicate: false,
    });

    // Combine raw mobile punches + biometric punches on that day for deterministic computation
    const windowStart = new Date(`${attendanceDate}T00:00:00.000Z`);
    const windowEnd = new Date(`${addCalendarDays(attendanceDate, 2)}T00:00:00.000Z`);
    const bioPunches = await biometricStore.listBiometricPunchesForWindow(
      emp.id,
      windowStart,
      windowEnd,
    );
    const mobilePunches = await attendanceStore.listPunchesForDate(emp.id, attendanceDate);
    const combinedPunches = [...mobilePunches, ...bioPunches].filter((p) => {
      const pIst = toIstDateString(p.punchTime);
      return pIst === attendanceDate || pIst === addCalendarDays(attendanceDate, 1);
    });

    const shift = await attendanceStore.getShiftForEmployeeDate(emp.id, attendanceDate);
    const computed = computeDailyAttendance({
      attendanceDate,
      punches: combinedPunches,
      shift,
      isOvertimeEligible: emp.isOvertimeEligible,
      nowUtc: params.punchTime,
    });

    await attendanceStore.upsertDailyAttendance({
      employeeId: emp.id,
      attendanceDate,
      shiftTemplateId: shift.id,
      status: computed.status,
      firstIn: computed.firstIn,
      lastOut: computed.lastOut,
      grossWorkedMinutes: computed.grossWorkedMinutes,
      netWorkedMinutes: computed.netWorkedMinutes,
      lateByMinutes: computed.lateByMinutes,
      earlyExitMinutes: computed.earlyExitMinutes,
      overtimeMinutes: computed.overtimeMinutes,
      isRegularized: false,
      isLockedForPayroll: false,
      remarks: null,
    });

    realtimeBus.publish({
      type: 'attendance.punch',
      payload: {
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        name: `${emp.firstName} ${emp.lastName}`,
        status: computed.status,
        punchTimeIso: params.punchTime.toISOString(),
        source: PunchSource.BIOMETRIC_DEVICE,
      },
    });

    return 'INGESTED';
  }

  app.post('/biometric/ingest', async (request, reply) => {
    const device = await verifyDeviceHmac(request);
    const parsed = BiometricIngestBatchSchema.safeParse(request.body);
    if (!parsed.success) {
      throw badRequest('Invalid biometric batch payload', { issues: parsed.error.flatten() });
    }

    let ingested = 0;
    let duplicates = 0;
    let unmapped = 0;
    let locked = 0;

    for (const item of parsed.data.punches) {
      const punchTime = new Date(item.punchTimeIso);
      const employeeId = await biometricStore.findEmployeeIdByBiometricUserId(
        item.biometricUserId,
      );
      if (!employeeId) {
        await biometricStore.queueUnmappedPunch({
          deviceId: device.id,
          deviceCode: device.deviceCode,
          biometricUserId: item.biometricUserId,
          externalPunchId: item.externalPunchId,
          punchTime,
        });
        unmapped += 1;
        continue;
      }

      const outcome = await ingestMappedPunch({
        employeeId,
        deviceId: device.id,
        externalPunchId: item.externalPunchId,
        punchTime,
      });
      if (outcome === 'INGESTED') ingested += 1;
      else if (outcome === 'DUPLICATE') duplicates += 1;
      else locked += 1;
    }

    await biometricStore.recordHeartbeat(device.id, parsed.data.syncCursor);
    if (unmapped > 0) {
      realtimeBus.publish({
        type: 'biometric.unmapped',
        payload: { deviceCode: device.deviceCode, biometricUserId: 'MULTIPLE', count: unmapped },
      });
    }

    return reply.send({
      success: true,
      data: { ingested, duplicates, unmapped, locked },
      requestId: request.requestId,
    });
  });

  app.post('/biometric/heartbeat', async (request, reply) => {
    const device = await verifyDeviceHmac(request);
    const parsed = BiometricHeartbeatSchema.safeParse(request.body);
    if (!parsed.success) {
      throw badRequest('Invalid heartbeat payload');
    }
    await biometricStore.recordHeartbeat(device.id, parsed.data.syncCursor);
    return reply.send({
      success: true,
      data: { deviceCode: device.deviceCode, ackAt: new Date().toISOString() },
      requestId: request.requestId,
    });
  });

  app.get(
    '/biometric/devices',
    { preHandler: [authenticate, requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const devices = await biometricStore.listDevices();
      return reply.send({ success: true, data: devices, requestId: request.requestId });
    },
  );

  app.post(
    '/biometric/devices',
    { preHandler: [authenticate, requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const parsed = BiometricDeviceCreateSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid biometric device payload', { issues: parsed.error.flatten() });
      }
      const created = await biometricStore.createDevice({
        ...parsed.data,
        ipAddress: parsed.data.ipAddress ?? null,
      });
      await auditStore.record({
        actorUserId: request.authUser!.userId,
        action: 'BIOMETRIC_DEVICE_REGISTERED',
        entityType: 'BiometricDevice',
        entityId: created.device.id,
        afterJson: { deviceCode: created.device.deviceCode },
        ipAddress: request.ip,
      });
      return reply.code(201).send({
        success: true,
        data: created, // Plain secret returned once on registration
        requestId: request.requestId,
      });
    },
  );

  app.get(
    '/biometric/unmapped',
    { preHandler: [authenticate, requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const list = await biometricStore.listUnmappedPunches();
      return reply.send({ success: true, data: list, requestId: request.requestId });
    },
  );

  app.post(
    '/biometric/unmapped/:biometricUserId/map',
    { preHandler: [authenticate, requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const { biometricUserId } = request.params as { biometricUserId: string };
      const parsed = MapBiometricUserSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Invalid mapping payload');
      }
      const emp = await employeeStore.findById(parsed.data.employeeId);
      if (!emp) throw notFound('Employee not found');

      await biometricStore.mapBiometricUserToEmployee(biometricUserId, emp.id);
      const queued = await biometricStore.popUnmappedPunchesForUser(biometricUserId);

      let replayedCount = 0;
      for (const item of queued) {
        const res = await ingestMappedPunch({
          employeeId: emp.id,
          deviceId: item.deviceId,
          externalPunchId: item.externalPunchId,
          punchTime: item.punchTime,
        });
        if (res === 'INGESTED') replayedCount += 1;
      }

      await auditStore.record({
        actorUserId: request.authUser!.userId,
        action: 'BIOMETRIC_ID_MAPPED',
        entityType: 'Employee',
        entityId: emp.id,
        afterJson: { biometricUserId, replayedCount },
        ipAddress: request.ip,
      });

      return reply.send({
        success: true,
        data: { employeeId: emp.id, biometricUserId, replayedCount },
        requestId: request.requestId,
      });
    },
  );
}
