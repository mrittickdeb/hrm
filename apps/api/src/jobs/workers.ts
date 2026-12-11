import { Queue, Worker, type ConnectionOptions } from 'bullmq';
import { dispatchDueTaskReminders } from '../modules/tasks/tasks.reminder.js';
import type { TaskStore } from '../modules/tasks/tasks.store.js';
import type { EmployeeStore } from '../modules/employees/employees.store.js';
import type { NotificationStore } from '../modules/notifications/notifications.store.js';

export const QUEUE_NAMES = {
  REMINDERS: 'skc-task-reminders',
} as const;

export function startBackgroundWorkers(params: {
  connection: ConnectionOptions;
  taskStore: TaskStore;
  employeeStore: EmployeeStore;
  notificationStore: NotificationStore;
}) {
  const reminderQueue = new Queue(QUEUE_NAMES.REMINDERS, { connection: params.connection });

  // Schedule repeatable 30-min check for tasks due within 24h
  void reminderQueue.upsertJobScheduler(
    'due-task-reminder-cron',
    { every: 30 * 60 * 1000 },
    { name: 'dispatch-due-task-reminders' },
  );

  const worker = new Worker(
    QUEUE_NAMES.REMINDERS,
    async () => {
      return dispatchDueTaskReminders({
        taskStore: params.taskStore,
        employeeStore: params.employeeStore,
        notificationStore: params.notificationStore,
      });
    },
    { connection: params.connection },
  );

  return {
    reminderQueue,
    worker,
    close: async () => {
      await worker.close();
      await reminderQueue.close();
    },
  };
}
