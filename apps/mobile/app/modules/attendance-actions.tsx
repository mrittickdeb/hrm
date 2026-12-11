import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { AttendanceStatus, Role } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { ApprovalActionCard } from '../../src/components/ApprovalActionCard';
import { apiRequest } from '../../src/services/apiClient';
import { useAuthStore } from '../../src/stores/authStore';

interface CorrectionVm {
  id: string;
  employeeId: string;
  attendanceDate: string;
  reason: string;
  status: string;
}

interface EmployeeLite {
  id: string;
  firstName: string;
  lastName: string;
  employeeCode: string;
}

export default function AttendanceActionsScreen() {
  const user = useAuthStore((s) => s.user);
  const viewingAsRole = useAuthStore((s) => s.viewingAsRole) ?? user?.role ?? Role.EMPLOYEE;
  const isApprover = viewingAsRole !== Role.EMPLOYEE;
  const isHr = viewingAsRole === Role.HR_ADMIN || viewingAsRole === Role.SUPER_ADMIN;

  const [dateStr, setDateStr] = useState(new Date().toISOString().slice(0, 10));
  const [inTime, setInTime] = useState('09:30');
  const [outTime, setOutTime] = useState('18:30');
  const [reason, setReason] = useState('');

  const [manualEmpId, setManualEmpId] = useState('');
  const [manualStatus, setManualStatus] = useState<AttendanceStatus>(AttendanceStatus.PRESENT);
  const [manualRemarks, setManualRemarks] = useState('Verified by HR register');
  const [msg, setMsg] = useState<string | null>(null);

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
  const selectedManualEmp = manualEmpId || team[0]?.id || '';

  const submitCorrection = async () => {
    setMsg(null);
    try {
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
      setMsg('Attendance correction submitted for manager review.');
      await refetchCorr();
    } catch (err: any) {
      setMsg(err?.message ?? 'Failed to submit correction');
    }
  };

  const reviewCorrection = async (id: string, decision: 'APPROVED' | 'REJECTED', rejectionReason?: string) => {
    await apiRequest(`/attendance/corrections/${id}/review`, {
      method: 'PATCH',
      body: { decision, rejectionReason },
    });
    await refetchCorr();
  };

  const submitManual = async () => {
    setMsg(null);
    if (!selectedManualEmp) return;
    try {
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
      setMsg(`Manual attendance (${manualStatus}) saved for ${dateStr}.`);
    } catch (err: any) {
      setMsg(err?.message ?? 'Manual entry failed');
    }
  };

  const pendingApprovals = corrections.filter(
    (c) => c.status === 'PENDING' && c.employeeId !== user?.employeeId,
  );

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {msg ? (
        <LedgerCard style={{ backgroundColor: Colors.presentBg }}>
          <Text style={[Typography.caption, { color: Colors.presentInk }]}>{msg}</Text>
        </LedgerCard>
      ) : null}

      <LedgerCard style={styles.card}>
        <Text style={Typography.h2}>Request Attendance Correction</Text>
        <Text style={Typography.caption}>Date (YYYY-MM-DD)</Text>
        <TextInput value={dateStr} onChangeText={setDateStr} style={[styles.input, Typography.tabular]} />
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
        <Pressable onPress={() => void submitCorrection()} style={styles.btn}>
          <Text style={styles.btnText}>Submit Correction</Text>
        </Pressable>
      </LedgerCard>

      {isHr ? (
        <LedgerCard style={styles.card}>
          <Text style={Typography.h2}>Manual Attendance Override (HR)</Text>
          <View style={styles.chipRow}>
            {team.slice(0, 6).map((emp) => (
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
          <Pressable onPress={() => void submitManual()} style={styles.btn}>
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
                employeeName={emp ? `${emp.firstName} ${emp.lastName}` : c.employeeId}
                employeeCode={emp?.employeeCode ?? null}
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
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.canvas },
  content: { padding: Spacing.lg, gap: Spacing.md },
  card: { gap: Spacing.sm },
  row: { flexDirection: 'row', gap: Spacing.sm },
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
