import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { LeaveCode, Role } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { LedgerKpiStrip } from '../../src/components/LedgerKpiStrip';
import { StatusBadge } from '../../src/components/StatusBadge';
import { ApprovalActionCard } from '../../src/components/ApprovalActionCard';
import { apiRequest } from '../../src/services/apiClient';
import { useAuthStore } from '../../src/stores/authStore';

interface LeaveBalanceVm {
  leaveCode: LeaveCode;
  available: number;
  used: number;
  pending: number;
}

interface LeaveReqVm {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string | null;
  leaveCode: LeaveCode;
  startDate: string;
  endDate: string;
  totalDays: number;
  sandwichDays: number;
  reason: string;
  status: string;
  deptConcurrentLeaves: number;
}

export default function LeaveManagementScreen() {
  const user = useAuthStore((s) => s.user);
  const viewingAsRole = useAuthStore((s) => s.viewingAsRole) ?? user?.role ?? Role.EMPLOYEE;
  const isApprover = viewingAsRole !== Role.EMPLOYEE;

  const [leaveCode, setLeaveCode] = useState<LeaveCode>(LeaveCode.CL);
  const [startDate, setStartDate] = useState('2026-12-15');
  const [endDate, setEndDate] = useState('2026-12-16');
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState<{
    workingLeaveDays: number;
    sandwichDays: number;
    totalDays: number;
    remainingAfterApproval: number | null;
  } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const { data: balances = [], refetch: refetchBal } = useQuery({
    queryKey: ['leave-balances'],
    queryFn: () => apiRequest<LeaveBalanceVm[]>('/leaves/balances'),
  });

  const { data: requests = [], refetch: refetchReqs } = useQuery({
    queryKey: ['leave-requests'],
    queryFn: () => apiRequest<LeaveReqVm[]>('/leaves/requests'),
  });

  const { data: holidays = [] } = useQuery({
    queryKey: ['holidays'],
    queryFn: () =>
      apiRequest<Array<{ id: string; name: string; date: string; isOptional: boolean }>>('/holidays'),
  });

  const runPreview = async () => {
    setFeedback(null);
    try {
      const p = await apiRequest<{
        workingLeaveDays: number;
        sandwichDays: number;
        totalDays: number;
        remainingAfterApproval: number | null;
      }>('/leaves/preview', {
        method: 'POST',
        body: { leaveCode, startDate, endDate, isStartHalfDay: false, isEndHalfDay: false },
      });
      setPreview(p);
    } catch (err: any) {
      setFeedback(err?.message ?? 'Preview failed');
    }
  };

  const submitLeave = async () => {
    setFeedback(null);
    try {
      await apiRequest('/leaves/requests', {
        method: 'POST',
        body: { leaveCode, startDate, endDate, reason },
      });
      setReason('');
      setPreview(null);
      setFeedback('Leave application submitted');
      await Promise.all([refetchBal(), refetchReqs()]);
    } catch (err: any) {
      setFeedback(err?.message ?? 'Submission failed');
    }
  };

  const reviewLeave = async (id: string, decision: 'APPROVED' | 'REJECTED', rejectionReason?: string) => {
    await apiRequest(`/leaves/requests/${id}/review`, {
      method: 'PATCH',
      body: { decision, rejectionReason },
    });
    await Promise.all([refetchBal(), refetchReqs()]);
  };

  const pendingApprovals = requests.filter(
    (r) => r.status === 'PENDING' && r.employeeId !== user?.employeeId,
  );

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={Typography.micro}>MY LEAVE BALANCES (2026)</Text>
      <LedgerKpiStrip
        items={
          balances.length > 0
            ? balances.map((b) => ({
                key: b.leaveCode,
                label: b.leaveCode,
                value: b.available.toFixed(1),
                tone: Colors.brandPrimary,
              }))
            : [
                { key: 'CL', label: 'CL', value: '—' },
                { key: 'SL', label: 'SL', value: '—' },
                { key: 'EL', label: 'EL', value: '—' },
              ]
        }
      />

      <LedgerCard style={styles.formCard}>
        <Text style={Typography.h2}>Apply for Leave</Text>
        <View style={styles.chipRow}>
          {[LeaveCode.CL, LeaveCode.SL, LeaveCode.EL, LeaveCode.LOP].map((code) => (
            <Pressable
              key={code}
              onPress={() => setLeaveCode(code)}
              style={[styles.chip, leaveCode === code && styles.chipActive]}
            >
              <Text style={[styles.chipText, leaveCode === code && styles.chipTextActive]}>
                {code}
              </Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.dateRow}>
          <TextInput
            value={startDate}
            onChangeText={setStartDate}
            placeholder="YYYY-MM-DD"
            style={[styles.input, { flex: 1 }]}
          />
          <TextInput
            value={endDate}
            onChangeText={setEndDate}
            placeholder="YYYY-MM-DD"
            style={[styles.input, { flex: 1 }]}
          />
        </View>

        <TextInput
          value={reason}
          onChangeText={setReason}
          placeholder="Reason for leave..."
          placeholderTextColor={Colors.inkMuted}
          style={styles.input}
        />

        {preview ? (
          <View style={styles.previewBox}>
            <Text style={Typography.caption}>
              Working: {preview.workingLeaveDays}d · Sandwich: {preview.sandwichDays}d · Total:{' '}
              {preview.totalDays}d
            </Text>
            {preview.remainingAfterApproval !== null ? (
              <Text style={Typography.caption}>
                Balance after approval: {preview.remainingAfterApproval.toFixed(1)}d
              </Text>
            ) : null}
          </View>
        ) : null}

        {feedback ? <Text style={Typography.caption}>{feedback}</Text> : null}

        <View style={styles.dateRow}>
          <Pressable onPress={() => void runPreview()} style={styles.secondaryBtn}>
            <Text style={styles.secondaryBtnText}>Check Days</Text>
          </Pressable>
          <Pressable onPress={() => void submitLeave()} style={styles.primaryBtn}>
            <Text style={styles.primaryBtnText}>Submit Leave</Text>
          </Pressable>
        </View>
      </LedgerCard>

      {isApprover && pendingApprovals.length > 0 ? (
        <View style={styles.section}>
          <Text style={Typography.micro}>PENDING TEAM APPROVALS</Text>
          {pendingApprovals.map((req) => (
            <ApprovalActionCard
              key={req.id}
              employeeName={req.employeeName}
              employeeCode={req.employeeCode}
              requestTag={`${req.leaveCode} · ${req.totalDays}d`}
              dateRangeLabel={`${req.startDate} → ${req.endDate}`}
              reason={req.reason}
              deptConcurrentLeaves={req.deptConcurrentLeaves}
              onApprove={() => reviewLeave(req.id, 'APPROVED')}
              onReject={(r) => reviewLeave(req.id, 'REJECTED', r)}
            />
          ))}
        </View>
      ) : null}

      <View style={styles.section}>
        <Text style={Typography.micro}>COMPANY HOLIDAY CALENDAR</Text>
        {holidays.length === 0 ? (
          <LedgerCard>
            <Text style={Typography.body}>No holidays listed for this year yet.</Text>
          </LedgerCard>
        ) : (
          holidays.map((h) => (
            <LedgerCard key={h.id} style={styles.histCard}>
              <View style={styles.histTop}>
                <Text style={Typography.h3}>{h.name}</Text>
                <StatusBadge label={h.date} tone={h.isOptional ? 'neutral' : 'leave'} />
              </View>
            </LedgerCard>
          ))
        )}
      </View>

      <View style={styles.section}>
        <Text style={Typography.micro}>LEAVE HISTORY</Text>
        {requests.map((r) => (
          <LedgerCard key={r.id} style={styles.histCard}>
            <View style={styles.histTop}>
              <Text style={[Typography.h3, Typography.tabular]}>
                {r.leaveCode} · {r.startDate} → {r.endDate}
              </Text>
              <StatusBadge
                label={r.status}
                tone={
                  r.status === 'APPROVED'
                    ? 'present'
                    : r.status === 'REJECTED'
                      ? 'absent'
                      : 'late'
                }
              />
            </View>
            <Text style={Typography.caption}>
              {r.totalDays} day(s)
              {r.sandwichDays > 0 ? ` (includes ${r.sandwichDays} sandwich day)` : ''}
            </Text>
          </LedgerCard>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.canvas },
  content: { padding: Spacing.lg, gap: Spacing.md },
  formCard: { gap: Spacing.sm },
  chipRow: { flexDirection: 'row', gap: Spacing.sm },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radii.badge,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  chipActive: { backgroundColor: Colors.brandPrimary, borderColor: Colors.brandPrimary },
  chipText: { fontSize: 12, fontWeight: '700', color: Colors.inkPrimary },
  chipTextActive: { color: Colors.inkInverse },
  dateRow: { flexDirection: 'row', gap: Spacing.sm },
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
  previewBox: {
    backgroundColor: Colors.brandSoft,
    borderRadius: Radii.badge,
    padding: Spacing.sm,
    gap: 2,
  },
  primaryBtn: {
    flex: 1,
    backgroundColor: Colors.brandPrimary,
    borderRadius: Radii.control,
    paddingVertical: 12,
    alignItems: 'center',
  },
  primaryBtnText: { color: Colors.inkInverse, fontWeight: '700', fontSize: 14 },
  secondaryBtn: {
    flex: 1,
    backgroundColor: Colors.surfaceSubtle,
    borderRadius: Radii.control,
    paddingVertical: 12,
    alignItems: 'center',
  },
  secondaryBtnText: { color: Colors.inkPrimary, fontWeight: '700', fontSize: 14 },
  section: { gap: Spacing.sm },
  histCard: { gap: 4 },
  histTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
