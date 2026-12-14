import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Role } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { StatusBadge } from '../../src/components/StatusBadge';
import { DatePickerField } from '../../src/components/DatePickerField';
import { ActionFeedbackModal, useActionFeedback } from '../../src/components/ActionConfirmModal';
import { apiRequest } from '../../src/services/apiClient';
import { useAuthStore } from '../../src/stores/authStore';

interface ShiftTemplateVm {
  id: string;
  name: string;
  code: string;
  startTime: string;
  endTime: string;
  isCrossMidnight: boolean;
}

interface RosterVm {
  id: string;
  employeeId: string;
  shiftTemplateId: string | null;
  rosterDate: string;
  isWeeklyOff: boolean;
}

interface SwapVm {
  id: string;
  requesterId: string;
  targetEmployeeId: string;
  rosterDate: string;
  reason: string;
  status: string;
}

interface EmployeeLite {
  id: string;
  firstName: string;
  employeeCode: string;
}

export default function ShiftsScreen() {
  const user = useAuthStore((s) => s.user);
  const viewingAsRole = useAuthStore((s) => s.viewingAsRole) ?? user?.role ?? Role.EMPLOYEE;
  const canManage = viewingAsRole !== Role.EMPLOYEE;

  const [selectedShiftId, setSelectedShiftId] = useState('');
  const [selectedEmpIds, setSelectedEmpIds] = useState<string[]>([]);
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(
    new Date(Date.now() + 6 * 86_400_000).toISOString().slice(0, 10),
  );
  const [swapTargetId, setSwapTargetId] = useState('');
  const [swapDate, setSwapDate] = useState(new Date().toISOString().slice(0, 10));
  const [swapReason, setSwapReason] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [isErr, setIsErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const { confirmAction, showError, modalProps } = useActionFeedback();

  const { data: templates = [] } = useQuery({
    queryKey: ['shift-templates'],
    queryFn: () => apiRequest<ShiftTemplateVm[]>('/shifts/templates'),
  });

  const { data: roster = [], refetch: refetchRoster } = useQuery({
    queryKey: ['shift-roster'],
    queryFn: () => apiRequest<RosterVm[]>('/shifts/roster'),
  });

  const { data: swaps = [], refetch: refetchSwaps } = useQuery({
    queryKey: ['shift-swaps'],
    queryFn: () => apiRequest<SwapVm[]>('/shifts/swaps'),
  });

  const { data: team = [] } = useQuery({
    queryKey: ['shifts-team'],
    enabled: canManage,
    queryFn: () => apiRequest<EmployeeLite[]>('/employees'),
  });

  const { data: colleagues = [] } = useQuery({
    queryKey: ['shift-colleagues'],
    queryFn: () => apiRequest<Array<{ id: string; firstName: string; lastName: string; employeeCode: string }>>('/employees/colleagues'),
  });

  const assignableTeam =
    viewingAsRole === Role.MANAGER
      ? team.filter((e) => e.id !== user?.employeeId)
      : team;
  const selectedColleagueId = swapTargetId || colleagues[0]?.id || '';

  const templateMap = Object.fromEntries(templates.map((t) => [t.id, t]));
  const activeShiftId = selectedShiftId || templates[0]?.id || '';

  const toggleEmp = (id: string) => {
    setSelectedEmpIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const assignRoster = () => {
    setMsg(null);
    setIsErr(false);
    const empIds =
      selectedEmpIds.length > 0 ? selectedEmpIds : assignableTeam.slice(0, 3).map((e) => e.id);
    if (!activeShiftId || empIds.length === 0) {
      showError('Missing Selection', 'Select a shift template and at least one employee.');
      return;
    }
    confirmAction({
      title: 'Assign Shift Roster?',
      message: `Assign shift to ${empIds.length} employee(s) from ${startDate} to ${endDate}?`,
      confirmLabel: 'Yes, Assign',
      cancelLabel: 'No',
      successTitle: 'Roster Assigned',
      onConfirm: async () => {
        const res = await apiRequest<{ assignedSlots: number }>('/shifts/roster/assign', {
          method: 'POST',
          body: {
            mode: 'DIRECT',
            employeeIds: empIds,
            shiftTemplateIds: [activeShiftId],
            startDate,
            endDate,
            weeklyOffWeekday: 0,
          },
        });
        await refetchRoster();
        return `Assigned ${res.assignedSlots} shift roster slot(s).`;
      },
    });
  };

  const requestSwap = () => {
    setMsg(null);
    setIsErr(false);
    if (!selectedColleagueId || swapReason.trim().length < 5) {
      showError('Missing Details', 'Select a colleague and enter a reason (min 5 characters).');
      return;
    }
    confirmAction({
      title: 'Submit Shift Swap?',
      message: `Request shift swap on ${swapDate}?`,
      confirmLabel: 'Yes, Submit',
      cancelLabel: 'No',
      successTitle: 'Swap Requested',
      onConfirm: async () => {
        await apiRequest('/shifts/swaps', {
          method: 'POST',
          body: { targetEmployeeId: selectedColleagueId, rosterDate: swapDate, reason: swapReason.trim() },
        });
        setSwapReason('');
        await refetchSwaps();
        return 'Your shift swap request has been submitted.';
      },
    });
  };

  const reviewSwap = (id: string, decision: 'APPROVED' | 'REJECTED') => {
    confirmAction({
      title: decision === 'APPROVED' ? 'Approve Shift Swap?' : 'Reject Shift Swap?',
      message: `${decision === 'APPROVED' ? 'Approve' : 'Reject'} this colleague shift swap request?`,
      confirmLabel: decision === 'APPROVED' ? 'Yes, Approve' : 'Yes, Reject',
      cancelLabel: 'No',
      destructive: decision === 'REJECTED',
      successTitle: decision === 'APPROVED' ? 'Swap Approved' : 'Swap Rejected',
      onConfirm: async () => {
        await apiRequest(`/shifts/swaps/${id}/review`, {
          method: 'PATCH',
          body: {
            decision,
            ...(decision === 'REJECTED' ? { rejectionReason: 'Shift coverage conflict' } : {}),
          },
        });
        await Promise.all([refetchSwaps(), refetchRoster()]);
        return `Shift swap ${decision.toLowerCase()}.`;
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
      {msg ? (
        <LedgerCard style={{ backgroundColor: isErr ? Colors.absentBg : Colors.presentBg }}>
          <Text
            style={[
              Typography.caption,
              { color: isErr ? Colors.absentInk : Colors.presentInk, fontWeight: '600' },
            ]}
          >
            {msg}
          </Text>
        </LedgerCard>
      ) : null}

      {canManage ? (
        <LedgerCard style={styles.card}>
          <Text style={Typography.h2}>Assign Shift Roster</Text>
          <View style={styles.chipRow}>
            {templates.map((t) => (
              <Pressable
                key={t.id}
                onPress={() => setSelectedShiftId(t.id)}
                style={[styles.chip, activeShiftId === t.id && styles.chipActive]}
              >
                <Text style={[styles.chipText, activeShiftId === t.id && styles.chipTextActive]}>
                  {t.code}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.chipRow}>
            {assignableTeam.map((emp) => {
              const chosen = selectedEmpIds.includes(emp.id);
              return (
                <Pressable
                  key={emp.id}
                  onPress={() => toggleEmp(emp.id)}
                  style={[styles.chip, chosen && styles.chipActive]}
                >
                  <Text style={[styles.chipText, chosen && styles.chipTextActive]}>
                    {emp.firstName} ({emp.employeeCode.slice(-4)})
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.row}>
            <DatePickerField
              label="From Date"
              value={startDate}
              onChange={(d) => {
                setStartDate(d);
                if (d > endDate) setEndDate(d);
              }}
            />
            <DatePickerField
              label="To Date"
              value={endDate}
              minDate={startDate}
              onChange={setEndDate}
            />
          </View>
          <Pressable onPress={assignRoster} style={styles.primaryBtn}>
            <Text style={styles.primaryText}>Assign Roster</Text>
          </Pressable>
        </LedgerCard>
      ) : null}

      <LedgerCard style={styles.card}>
        <Text style={Typography.h2}>Request Shift Swap</Text>
        <Text style={Typography.micro}>SELECT COLLEAGUE</Text>
        <View style={styles.chipRow}>
          {colleagues.map((col) => (
            <Pressable
              key={col.id}
              onPress={() => setSwapTargetId(col.id)}
              style={[styles.chip, selectedColleagueId === col.id && styles.chipActive]}
            >
              <Text
                style={[styles.chipText, selectedColleagueId === col.id && styles.chipTextActive]}
              >
                {col.firstName} ({col.employeeCode.slice(-4)})
              </Text>
            </Pressable>
          ))}
        </View>
        <DatePickerField label="Swap Date" value={swapDate} onChange={setSwapDate} />
        <TextInput
          value={swapReason}
          onChangeText={setSwapReason}
          placeholder="Reason for swap..."
          style={styles.input}
        />
        <Pressable onPress={requestSwap} style={styles.primaryBtn}>
          <Text style={styles.primaryText}>Submit Swap Request</Text>
        </Pressable>
      </LedgerCard>

      {swaps.length > 0 ? (
        <>
          <Text style={[Typography.micro, { marginTop: Spacing.sm }]}>SHIFT SWAPS</Text>
          {swaps.map((s) => (
            <LedgerCard key={s.id} style={styles.card}>
              <View style={styles.row}>
                <Text style={[Typography.h3, Typography.tabular]}>{s.rosterDate}</Text>
                <StatusBadge label={s.status} tone={s.status === 'APPROVED' ? 'present' : 'late'} />
              </View>
              <Text style={Typography.caption}>{s.reason}</Text>
              {canManage && s.status === 'PENDING' && s.requesterId !== user?.employeeId ? (
                <View style={styles.row}>
                  <Pressable
                    onPress={() => reviewSwap(s.id, 'REJECTED')}
                    style={styles.secondaryBtn}
                  >
                    <Text style={styles.secondaryText}>Reject</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => reviewSwap(s.id, 'APPROVED')}
                    style={[styles.primaryBtn, { flex: 1 }]}
                  >
                    <Text style={styles.primaryText}>Approve Swap</Text>
                  </Pressable>
                </View>
              ) : null}
            </LedgerCard>
          ))}
        </>
      ) : null}

      <Text style={[Typography.micro, { marginTop: Spacing.sm }]}>SHIFT TEMPLATES</Text>
      {templates.map((t) => (
        <LedgerCard key={t.id} style={styles.card}>
          <View style={styles.row}>
            <Text style={Typography.h3}>{t.name}</Text>
            <StatusBadge
              label={t.isCrossMidnight ? `${t.code} · NIGHT` : t.code}
              tone={t.isCrossMidnight ? 'late' : 'present'}
            />
          </View>
          <Text style={[Typography.caption, Typography.tabular]}>
            {t.startTime} – {t.endTime} IST
          </Text>
        </LedgerCard>
      ))}

      <Text style={[Typography.micro, { marginTop: Spacing.sm }]}>7-DAY SHIFT ROSTER</Text>
      {roster.length === 0 ? (
        <LedgerCard>
          <Text style={Typography.body}>No roster entries assigned for this week.</Text>
        </LedgerCard>
      ) : (
        roster.map((r) => {
          const tpl = r.shiftTemplateId ? templateMap[r.shiftTemplateId] : null;
          return (
            <LedgerCard key={r.id} style={styles.card}>
              <View style={styles.row}>
                <Text style={[Typography.h3, Typography.tabular]}>{r.rosterDate}</Text>
                <StatusBadge
                  label={r.isWeeklyOff ? 'WEEKLY OFF' : tpl?.code ?? 'ASSIGNED'}
                  tone={r.isWeeklyOff ? 'neutral' : 'present'}
                />
              </View>
              {!r.isWeeklyOff && tpl ? (
                <Text style={[Typography.caption, Typography.tabular]}>
                  {tpl.name} ({tpl.startTime} – {tpl.endTime})
                </Text>
              ) : null}
            </LedgerCard>
          );
        })
      )}
    </ScrollView>
    <ActionFeedbackModal {...modalProps} />
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.canvas },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl, gap: Spacing.sm },
  card: { gap: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  input: {
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: Radii.control,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    fontSize: 13,
    color: Colors.inkPrimary,
    backgroundColor: Colors.surface,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: Radii.badge,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  chipActive: { backgroundColor: Colors.brandPrimary, borderColor: Colors.brandPrimary },
  chipText: { fontSize: 11, fontWeight: '700', color: Colors.inkPrimary },
  chipTextActive: { color: Colors.inkInverse },
  primaryBtn: {
    backgroundColor: Colors.brandPrimary,
    borderRadius: Radii.control,
    paddingVertical: 10,
    alignItems: 'center',
  },
  primaryText: { color: Colors.inkInverse, fontWeight: '700', fontSize: 13 },
  secondaryBtn: {
    flex: 1,
    backgroundColor: Colors.absentBg,
    borderRadius: Radii.control,
    paddingVertical: 10,
    alignItems: 'center',
  },
  secondaryText: { color: Colors.absentInk, fontWeight: '700', fontSize: 13 },
});
