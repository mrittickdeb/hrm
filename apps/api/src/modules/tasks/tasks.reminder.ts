import { NotificationType } from '@sukhochaya/shared';
import type { EmployeeStore } from '../employees/employees.store.js';
import type { NotificationStore } from '../notifications/notifications.store.js';
import type { TaskStore } from './tasks.store.js';

/**
 * Repeatable reminder dispatcher (runs every 30 mins in BullMQ worker).
 * Finds tasks due within 24 hours whose reminderSent === false, sends push/in-app notification,
 * and atomically flips reminderSent = true so reminders are never duplicated.
 */
export async function dispatchDueTaskReminders(params: {
  taskStore: TaskStore;
  employeeStore: EmployeeStore;
  notificationStore: NotificationStore;
  now?: Date;
  horizonHours?: number;
}): Promise<{ dispatchedCount: number; taskIds: string[] }> {
  const now = params.now ?? new Date();
  const horizonHours = params.horizonHours ?? 24;
  const dueTasks = await params.taskStore.findDueForReminder(now, horizonHours);
  if (dueTasks.length === 0) {
    return { dispatchedCount: 0, taskIds: [] };
  }

  const notificationsToSend: Array<{
    userId: string;
    type: string;
    title: string;
    body: string;
    deepLink: string;
  }> = [];
  const sentTaskIds: string[] = [];

  for (const task of dueTasks) {
    const emp = await params.employeeStore.findById(task.assigneeId);
    if (!emp) continue;
    notificationsToSend.push({
      userId: emp.userId,
      type: NotificationType.TASK,
      title: 'Task deadline approaching',
      body: `"${task.title}" is due within ${horizonHours} hours.`,
      deepLink: `/modules/tasks?id=${task.id}`,
    });
    sentTaskIds.push(task.id);
  }

  await params.notificationStore.createNotificationsBatch(notificationsToSend);
  const marked = await params.taskStore.markReminderSent(sentTaskIds);

  return { dispatchedCount: marked, taskIds: sentTaskIds };
}
