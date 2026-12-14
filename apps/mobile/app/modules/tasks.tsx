import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Role, TaskPriority, TaskStatus } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { StatusBadge, type BadgeTone } from '../../src/components/StatusBadge';
import { DatePickerField } from '../../src/components/DatePickerField';
import { ActionFeedbackModal, useActionFeedback } from '../../src/components/ActionConfirmModal';
import { apiRequest } from '../../src/services/apiClient';
import { useAuthStore } from '../../src/stores/authStore';

interface TaskVm {
  id: string;
  title: string;
  description: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  dueDate: string;
  progressPct: number;
}

interface EmployeeLite {
  id: string;
  firstName: string;
  lastName: string;
  employeeCode: string;
}

function priorityTone(p: TaskPriority): BadgeTone {
  if (p === TaskPriority.URGENT || p === TaskPriority.HIGH) return 'absent';
  if (p === TaskPriority.MEDIUM) return 'late';
  return 'neutral';
}

export default function TasksScreen() {
  const user = useAuthStore((s) => s.user);
  const viewingAsRole = useAuthStore((s) => s.viewingAsRole) ?? user?.role ?? Role.EMPLOYEE;
  const canAssign = viewingAsRole !== Role.EMPLOYEE;

  const [filterStatus, setFilterStatus] = useState<'ALL' | TaskStatus>('ALL');
  const [title, setTitle] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [priority, setPriority] = useState<TaskPriority>(TaskPriority.MEDIUM);
  const [dueDateStr, setDueDateStr] = useState(
    new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10),
  );
  const [msg, setMsg] = useState<string | null>(null);
  const [isErr, setIsErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const { confirmAction, showError, modalProps } = useActionFeedback();

  const { data: tasks = [], refetch } = useQuery({
    queryKey: ['tasks', filterStatus],
    queryFn: () =>
      apiRequest<TaskVm[]>(
        filterStatus === 'ALL' ? '/tasks' : `/tasks?status=${filterStatus}`,
      ),
  });

  const { data: team = [] } = useQuery({
    queryKey: ['tasks-team'],
    enabled: canAssign,
    queryFn: () => apiRequest<EmployeeLite[]>('/employees'),
  });

  const assignableTeam =
    viewingAsRole === Role.MANAGER
      ? team.filter((e) => e.id !== user?.employeeId)
      : team;
  const selectedAssignee = assigneeId || assignableTeam[0]?.id || team[0]?.id || '';

  const createTask = () => {
    setMsg(null);
    setIsErr(false);
    if (title.trim().length < 3 || !selectedAssignee) {
      showError('Missing Details', 'Enter a task title (min 3 chars) and select an assignee.');
      return;
    }
    confirmAction({
      title: 'Assign New Task?',
      message: `Assign "${title.trim()}" (${priority}) due ${dueDateStr}?`,
      confirmLabel: 'Yes, Assign',
      cancelLabel: 'No',
      successTitle: 'Task Assigned',
      onConfirm: async () => {
        await apiRequest('/tasks', {
          method: 'POST',
          body: {
            title: title.trim(),
            assigneeId: selectedAssignee,
            priority,
            dueDateIso: `${dueDateStr}T18:00:00+05:30`,
          },
        });
        setTitle('');
        await refetch();
        return 'Task assigned and employee notified.';
      },
    });
  };

  const advanceStatus = (task: TaskVm) => {
    const next =
      task.status === TaskStatus.TODO
        ? TaskStatus.IN_PROGRESS
        : TaskStatus.COMPLETED;
    confirmAction({
      title: next === TaskStatus.IN_PROGRESS ? 'Start Task?' : 'Mark Task Completed?',
      message: `"${task.title}" will move to ${next.replace('_', ' ')}.`,
      confirmLabel: 'Yes, Update',
      cancelLabel: 'No',
      successTitle: 'Task Updated',
      onConfirm: async () => {
        await apiRequest(`/tasks/${task.id}/status`, {
          method: 'PATCH',
          body: { status: next, progressPct: next === TaskStatus.IN_PROGRESS ? 50 : 100 },
        });
        await refetch();
        return `Task marked ${next.replace('_', ' ')}.`;
      },
    });
  };

  return (
    <>
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      {canAssign ? (
        <LedgerCard style={styles.card}>
          <Text style={Typography.h2}>Assign New Task</Text>
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder="Task title (e.g. Lubricate Line B rollers)..."
            style={styles.input}
          />
          <Text style={Typography.micro}>ASSIGNEE</Text>
          <View style={styles.filterRow}>
            {(assignableTeam.length > 0 ? assignableTeam : team).map((emp) => (
              <Pressable
                key={emp.id}
                onPress={() => setAssigneeId(emp.id)}
                style={[styles.chip, selectedAssignee === emp.id && styles.chipActive]}
              >
                <Text style={[styles.chipText, selectedAssignee === emp.id && styles.chipTextActive]}>
                  {emp.firstName} ({emp.employeeCode.slice(-4)})
                </Text>
              </Pressable>
            ))}
          </View>
          <Text style={Typography.micro}>PRIORITY & DUE DATE</Text>
          <View style={styles.filterRow}>
            {[TaskPriority.LOW, TaskPriority.MEDIUM, TaskPriority.HIGH, TaskPriority.URGENT].map(
              (p) => (
                <Pressable
                  key={p}
                  onPress={() => setPriority(p)}
                  style={[styles.chip, priority === p && styles.chipActive]}
                >
                  <Text style={[styles.chipText, priority === p && styles.chipTextActive]}>{p}</Text>
                </Pressable>
              ),
            )}
          </View>
          <DatePickerField label="Due Date" value={dueDateStr} onChange={setDueDateStr} />
          {msg ? (
            <Text style={[Typography.caption, { color: isErr ? Colors.absentInk : Colors.presentInk, fontWeight: '600' }]}>
              {msg}
            </Text>
          ) : null}
          <Pressable
            disabled={busy}
            onPress={createTask}
            style={[styles.actionBtn, busy && { opacity: 0.6 }]}
          >
            <Text style={styles.actionText}>{busy ? 'Assigning...' : 'Assign Task'}</Text>
          </Pressable>
        </LedgerCard>
      ) : null}

      <Text style={Typography.micro}>WORK & TASK TRACKER</Text>
      <View style={styles.filterRow}>
        {(['ALL', TaskStatus.TODO, TaskStatus.IN_PROGRESS, TaskStatus.COMPLETED] as const).map(
          (st) => (
            <Pressable
              key={st}
              onPress={() => setFilterStatus(st)}
              style={[styles.chip, filterStatus === st && styles.chipActive]}
            >
              <Text style={[styles.chipText, filterStatus === st && styles.chipTextActive]}>
                {st.replace('_', ' ')}
              </Text>
            </Pressable>
          ),
        )}
      </View>

      {tasks.length === 0 ? (
        <LedgerCard>
          <Text style={Typography.body}>No tasks matching this filter.</Text>
        </LedgerCard>
      ) : (
        tasks.map((task) => (
          <LedgerCard key={task.id} style={styles.card}>
            <View style={styles.row}>
              <Text style={[Typography.h3, { flex: 1 }]}>{task.title}</Text>
              <StatusBadge label={task.priority} tone={priorityTone(task.priority)} />
            </View>
            {task.description ? <Text style={Typography.caption}>{task.description}</Text> : null}
            <View style={styles.metaRow}>
              <Text style={[Typography.caption, Typography.tabular]}>
                Due: {task.dueDate.slice(0, 10)}
              </Text>
              <Text style={[Typography.caption, Typography.tabular]}>
                Progress: {task.progressPct}%
              </Text>
              <StatusBadge
                label={task.status}
                tone={task.status === TaskStatus.COMPLETED ? 'present' : 'leave'}
              />
            </View>
            {task.status !== TaskStatus.COMPLETED && task.status !== TaskStatus.CANCELLED ? (
              <Pressable onPress={() => advanceStatus(task)} style={styles.actionBtn}>
                <Text style={styles.actionText}>
                  {task.status === TaskStatus.TODO ? 'Start Work (50%)' : 'Mark Completed'}
                </Text>
              </Pressable>
            ) : null}
          </LedgerCard>
        ))
      )}
    </ScrollView>
    <ActionFeedbackModal {...modalProps} />
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.canvas },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl, gap: Spacing.sm },
  input: {
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: Radii.control,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    fontSize: 14,
    color: Colors.inkPrimary,
    backgroundColor: Colors.surface,
  },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs, marginBottom: 4 },
  chip: {
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: Radii.badge,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: Colors.surface,
  },
  chipActive: { backgroundColor: Colors.brandPrimary, borderColor: Colors.brandPrimary },
  chipText: { fontSize: 11, fontWeight: '700', color: Colors.inkPrimary },
  chipTextActive: { color: Colors.inkInverse },
  card: { gap: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  actionBtn: {
    marginTop: 4,
    backgroundColor: Colors.brandPrimary,
    borderRadius: Radii.control,
    paddingVertical: 10,
    alignItems: 'center',
  },
  actionText: { color: Colors.inkInverse, fontWeight: '700', fontSize: 13 },
});
