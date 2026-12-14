import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AttendanceStatus, Role, toIstDateString } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { StatusBadge } from '../../src/components/StatusBadge';
import { ApprovalActionCard } from '../../src/components/ApprovalActionCard';
import { DatePickerField } from '../../src/components/DatePickerField';
import { ActionFeedbackModal, useActionFeedback } from '../../src/components/ActionConfirmModal';
import { apiRequest } from '../../src/services/apiClient';
import { useAuthStore } from '../../src/stores/authStore';

interface CorrectionVm {
  id: string;
  employeeId: string;
  employeeName?: string | null;
  employeeCode?: string | null;
  attendanceDate: string;
  requestedIn?: string | null;
  requestedOut?: string | null;
  reason: string;
  status: string;
  rejectionReason?: string | null;
}

interface EmployeeLite {
  id: string;
  firstName: string;
  lastName: string;
  employeeCode: string;
}

export default function AttendanceActionsScreen() {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const viewingAsRole = useAuthStore((s) => s.viewingAsRole) ?? user?.role ?? Role.EMPLOYEE;
  const isApprover = viewingAsRole !== Role.EMPLOYEE;
  const isHr = viewingAsRole === Role.HR_ADMIN || viewingAsRole === Role.SUPER_ADMIN;

  const todayIst = toIstDateString(new Date());
  const [dateStr, setDateStr] = useState(todayIst);
  const [inTime, setInTime] = useState('09:30');
  const [outTime, setOutTime] = useState('18:30');
  const [reason, setReason] = useState('');

  const [manualEmpId, setManualEmpId] = useState('');
  const [manualStatus, setManualStatus] = useState<AttendanceStatus>(AttendanceStatus.PRESENT);
  const [manualRemarks, setManualRemarks] = useState('Verified by HR register');
  const [msg, setMsg] = useState<string | null>(null);
  const [isErr, setIsErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const { confirmAction, showError, modalProps } = useActionFeedback();

  const { data: corrections = [], refetch: refetchCorr } = useQuery({
    queryKey: ['attendance-corrections'],
    queryFn: () => apiRequest<CorrectionVm[]>('/attendance/corrections'),
  });

  const { data: team = [] } = useQuery({
    queryKey: ['att-actions-team'],
    enabled: isApprover,
    queryFn: () => apiRequest<EmployeeLite[]>('/employees'),
  });

  const empLookup = Object.fromEntries(team.map((e) => [e.id, e]));
  const manualTeam =
    viewingAsRole === Role.HR_ADMIN
      ? team.filter((e) => e.id !== user?.employeeId)
      : team;
  const selectedManualEmp = manualEmpId || manualTeam[0]?.id || '';

  const submitCorrection = () => {
    setMsg(null);
    setIsErr(false);
    if (dateStr > todayIst) {
      showError('Invalid Date', 'Attendance correction can only be requested for past or current dates, not future dates.');
      return;
    }
    if (reason.trim().length < 5) {
      showError('Reason Required', 'Enter a correction reason (at least 5 characters).');
      return;
    }
    confirmAction({
      title: 'Submit Attendance Correction?',
      message: `Request correction for ${dateStr} (${inTime} – ${outTime})?`,
      confirmLabel: 'Yes, Submit',
      cancelLabel: 'No',
      successTitle: 'Correction Submitted',
      onConfirm: async () => {
        await apiRequest('/attendance/corrections', {
          method: 'POST',
          body: {
            attendanceDate: dateStr,
            requestedInIso: `${dateStr}T${inTime}:00+05:30`,
            requestedOutIso: `${dateStr}T${outTime}:00+05:30`,
            reason: reason.trim(),
          },
        });
        setReason('');
        await refetchCorr();
        return `Your correction request for ${dateStr} has been sent for manager review.`;
      },
    });
  };

  const reviewCorrection = async (id: string, decision: 'APPROVED' | 'REJECTED', rejectionReason?: string) => {
    await apiRequest(`/attendance/corrections/${id}/review`, {
      method: 'PATCH',
      body: { decision, rejectionReason },
    });
    await Promise.all([
      refetchCorr(),
      queryClient.invalidateQueries({ queryKey: ['attendance-daily'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard-manager'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard-hr'] }),
    ]);
  };

  const submitManual = () => {
    if (!selectedManualEmp) return;
    confirmAction({
      title: 'Save Manual Attendance?',
      message: `Mark attendance as ${manualStatus} for ${dateStr}?`,
      confirmLabel: 'Yes, Save',
      cancelLabel: 'No',
      successTitle: 'Attendance Saved',
      onConfirm: async () => {
        await apiRequest('/attendance/manual', {
          method: 'POST',
          body: {
            employeeId: selectedManualEmp,
            attendanceDate: dateStr,
            status: manualStatus,
            firstInIso: `${dateStr}T${inTime}:00+05:30`,
            lastOutIso: `${dateStr}T${outTime}:00+05:30`,
            remarks: manualRemarks.trim(),
          },
        });
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['attendance-daily'] }),
          queryClient.invalidateQueries({ queryKey: ['dashboard-hr'] }),
        ]);
        return `Manual attendance (${manualStatus}) saved for ${dateStr}.`;
      },
    });
  };

  const pendingApprovals = corrections.filter(
    (c) => c.status === 'PENDING' && c.employeeId !== user?.employeeId,
  );
  const myCorrections = corrections.filter(
    (c) => !user?.employeeId || c.employeeId === user.employeeId,
  );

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

      <LedgerCard style={styles.card}>
        <Text style={Typography.h2}>Request Attendance Correction</Text>
        <DatePickerField label="Attendance Date" value={dateStr} maxDate={todayIst} onChange={setDateStr} />
        <View style={styles.row}>
          <TextInput value={inTime} onChangeText={setInTime} placeholder="09:30" style={[styles.input, { flex: 1 }]} />
          <TextInput value={outTime} onChangeText={setOutTime} placeholder="18:30" style={[styles.input, { flex: 1 }]} />
        </View>
        <TextInput
          value={reason}
          onChangeText={setReason}
          placeholder="e.g. Missed gate punch during power cut"
          style={styles.input}
        />
        <Pressable
          disabled={busy}
          onPress={submitCorrection}
          style={[styles.btn, busy && { opacity: 0.6 }]}
        >
          <Text style={styles.btnText}>{busy ? 'Submitting...' : 'Submit Correction'}</Text>
        </Pressable>
      </LedgerCard>

      {isHr ? (
        <LedgerCard style={styles.card}>
          <Text style={Typography.h2}>Manual Attendance Override (HR)</Text>
          <View style={styles.chipRow}>
            {manualTeam.slice(0, 6).map((emp) => (
              <Pressable
                key={emp.id}
                onPress={() => setManualEmpId(emp.id)}
                style={[styles.chip, selectedManualEmp === emp.id && styles.chipActive]}
              >
                <Text style={[styles.chipText, selectedManualEmp === emp.id && styles.chipTextActive]}>
                  {emp.firstName} ({emp.employeeCode.slice(-4)})
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.chipRow}>
            {[
              AttendanceStatus.PRESENT,
              AttendanceStatus.HALF_DAY,
              AttendanceStatus.ABSENT,
              AttendanceStatus.ON_LEAVE,
            ].map((st) => (
              <Pressable
                key={st}
                onPress={() => setManualStatus(st)}
                style={[styles.chip, manualStatus === st && styles.chipActive]}
              >
                <Text style={[styles.chipText, manualStatus === st && styles.chipTextActive]}>{st}</Text>
              </Pressable>
            ))}
          </View>
          <TextInput
            value={manualRemarks}
            onChangeText={setManualRemarks}
            placeholder="Override remarks..."
            style={styles.input}
          />
          <Pressable onPress={submitManual} style={styles.btn}>
            <Text style={styles.btnText}>Save Manual Entry</Text>
          </Pressable>
        </LedgerCard>
      ) : null}

      {isApprover && pendingApprovals.length > 0 ? (
        <View style={{ gap: Spacing.sm }}>
          <Text style={Typography.micro}>PENDING CORRECTION APPROVALS</Text>
          {pendingApprovals.map((c) => {
            const emp = empLookup[c.employeeId];
            return (
              <ApprovalActionCard
                key={c.id}
                employeeName={c.employeeName ?? (emp ? `${emp.firstName} ${emp.lastName}` : c.employeeId)}
                employeeCode={c.employeeCode ?? emp?.employeeCode ?? null}
                requestTag="CORRECTION"
                dateRangeLabel={c.attendanceDate}
                reason={c.reason}
                onApprove={() => reviewCorrection(c.id, 'APPROVED')}
                onReject={(r) => reviewCorrection(c.id, 'REJECTED', r)}
              />
            );
          })}
        </View>
      ) : null}

      <View style={{ gap: Spacing.sm }}>
        <Text style={Typography.micro}>MY CORRECTION REQUESTS</Text>
        {myCorrections.length === 0 ? (
          <LedgerCard>
            <Text style={Typography.body}>No correction requests submitted yet.</Text>
          </LedgerCard>
        ) : (
          myCorrections.map((c) => (
            <LedgerCard key={c.id} style={styles.card}>
              <View style={styles.histRow}>
                <Text style={[Typography.h3, Typography.tabular, { flex: 1, flexShrink: 1 }]}>
                  {c.attendanceDate}
                </Text>
                <StatusBadge
                  label={c.status}
                  tone={
                    c.status === 'APPROVED'
                      ? 'present'
                      : c.status === 'REJECTED'
                        ? 'absent'
                        : 'late'
                  }
                />
              </View>
              <Text style={Typography.body}>{c.reason}</Text>
              {c.rejectionReason ? (
                <Text style={[Typography.caption, { color: Colors.absentInk }]}>
                  Note: {c.rejectionReason}
                </Text>
              ) : null}
            </LedgerCard>
          ))
        )}
      </View>
    </ScrollView>
    <ActionFeedbackModal {...modalProps} />
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.canvas },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl, gap: Spacing.md },
  card: { gap: Spacing.sm },
  row: { flexDirection: 'row', gap: Spacing.sm },
  histRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: Spacing.sm },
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
  btn: {
    marginTop: 4,
    backgroundColor: Colors.brandPrimary,
    borderRadius: Radii.control,
    paddingVertical: 12,
    alignItems: 'center',
  },
  btnText: { color: Colors.inkInverse, fontWeight: '700', fontSize: 14 },
});
