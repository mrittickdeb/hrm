import type { FastifyInstance } from 'fastify';
import { AttendanceStatus, Role, toIstDateString } from '@sukhochaya/shared';
import { requireRoles } from '../../plugins/auth.js';
import type { EmployeeStore } from '../employees/employees.store.js';
import type { AttendanceStore } from '../attendance/attendance.store.js';
import type { RealtimeEvent, RealtimeEventBus } from './realtime.bus.js';

export function registerRealtimeAndMonitorRoutes(
  app: FastifyInstance,
  deps: {
    realtimeBus: RealtimeEventBus;
    employeeStore: EmployeeStore;
    attendanceStore: AttendanceStore;
    authenticate: (req: any, reply: any) => Promise<void>;
  },
) {
  const { realtimeBus, employeeStore, attendanceStore, authenticate } = deps;

  app.get(
    '/attendance/live-monitor',
    { preHandler: [authenticate, requireRoles(Role.MANAGER, Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const today = toIstDateString(new Date());
      const scope = request.accessScope!;
      const allowedEmployeeIds = scope.level === 'TEAM' ? scope.employeeIds : undefined;

      const [employees, todayDaily] = await Promise.all([
        employeeStore.list({ allowedEmployeeIds }),
        attendanceStore.listDailyRange({
          allowedEmployeeIds,
          startDate: today,
          endDate: today,
        }),
      ]);

      const dailyMap = new Map(todayDaily.map((d) => [d.employeeId, d]));
      const board = employees.map((emp) => {
        const d = dailyMap.get(emp.id);
        return {
          employeeId: emp.id,
          employeeCode: emp.employeeCode,
          name: `${emp.firstName} ${emp.lastName}`,
          departmentId: emp.departmentId,
          workerCategory: emp.workerCategory,
          status: d?.status ?? AttendanceStatus.ABSENT,
          firstIn: d?.firstIn ?? null,
          lastOut: d?.lastOut ?? null,
          lateByMinutes: d?.lateByMinutes ?? 0,
          overtimeMinutes: d?.overtimeMinutes ?? 0,
        };
      });

      return reply.send({
        success: true,
        data: { date: today, entries: board },
        requestId: request.requestId,
      });
    },
  );

  app.get(
    '/realtime/stream',
    { preHandler: [authenticate, requireRoles(Role.MANAGER, Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      reply.raw.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });

      const sendEvent = (ev: RealtimeEvent) => {
        reply.raw.write(`event: ${ev.type}\ndata: ${JSON.stringify(ev.payload)}\n\n`);
      };

      reply.raw.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
      const unsubscribe = realtimeBus.subscribe(sendEvent);

      const keepAlive = setInterval(() => {
        reply.raw.write(': keepalive\n\n');
      }, 25_000);

      request.raw.on('close', () => {
        clearInterval(keepAlive);
        unsubscribe();
      });

      return reply;
    },
  );
}
