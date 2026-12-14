import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LeaveCode, Role } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { LedgerKpiStrip } from '../../src/components/LedgerKpiStrip';
import { StatusBadge } from '../../src/components/StatusBadge';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApprovalActionCard } from '../../src/components/ApprovalActionCard';
import { DatePickerField } from '../../src/components/DatePickerField';
import { ActionFeedbackModal, useActionFeedback } from '../../src/components/ActionConfirmModal';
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
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const viewingAsRole = useAuthStore((s) => s.viewingAsRole) ?? user?.role ?? Role.EMPLOYEE;
  const isApprover = viewingAsRole !== Role.EMPLOYEE;
  const isHr = viewingAsRole === Role.HR_ADMIN || viewingAsRole === Role.SUPER_ADMIN;
  const { confirmAction, showError, modalProps } = useActionFeedback();

  const [leaveCode, setLeaveCode] = useState<LeaveCode>(LeaveCode.CL);
  const [startDate, setStartDate] = useState('2026-12-15');
  const [endDate, setEndDate] = useState('2026-12-16');
  const [reason, setReason] = useState('');
  const [holidayName, setHolidayName] = useState('');
  const [holidayDate, setHolidayDate] = useState('2026-12-25');
  const [holidayOptional, setHolidayOptional] = useState(false);
  const [preview, setPreview] = useState<{
    workingLeaveDays: number;
    sandwichDays: number;
    totalDays: number;
    remainingAfterApproval: number | null;
  } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [feedbackIsError, setFeedbackIsError] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const { data: balances = [], refetch: refetchBal } = useQuery({
    queryKey: ['leave-balances'],
    queryFn: () => apiRequest<LeaveBalanceVm[]>('/leaves/balances'),
  });

  const { data: requests = [], refetch: refetchReqs } = useQuery({
    queryKey: ['leave-requests'],
    queryFn: () => apiRequest<LeaveReqVm[]>('/leaves/requests'),
  });

  const { data: holidays = [], refetch: refetchHolidays } = useQuery({
    queryKey: ['holidays'],
    queryFn: () =>
      apiRequest<Array<{ id: string; name: string; date: string; isOptional: boolean }>>('/holidays'),
  });

  const addHoliday = () => {
    if (holidayName.trim().length < 2) {
      showError('Holiday Name Required', 'Enter the holiday name (at least 2 characters).');
      return;
    }
    confirmAction({
      title: 'Add Company Holiday?',
      message: `Add "${holidayName.trim()}" on ${holidayDate}${holidayOptional ? ' (Optional)' : ''}?`,
      confirmLabel: 'Yes, Add Holiday',
      cancelLabel: 'No',
      successTitle: 'Holiday Added',
      onConfirm: async () => {
        await apiRequest('/holidays', {
          method: 'POST',
          body: {
            name: holidayName.trim(),
            date: holidayDate,
            locationId: null,
            isOptional: holidayOptional,
          },
        });
        setHolidayName('');
        setHolidayOptional(false);
        await refetchHolidays();
        return `Added "${holidayName.trim()}" on ${holidayDate} to the company calendar.`;
      },
    });
  };

  const runPreview = async () => {
    if (previewing) return;
    setFeedback(null);
    setFeedbackIsError(false);
    setPreviewing(true);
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
      setFeedbackIsError(true);
      setFeedback(err?.message ?? 'Preview failed');
    } finally {
      setPreviewing(false);
    }
  };

  const submitLeave = () => {
    setFeedback(null);
    setFeedbackIsError(false);
    if (reason.trim().length < 5) {
      showError('Reason Required', 'Please enter a leave reason (at least 5 characters).');
      return;
    }
    confirmAction({
      title: `Submit ${leaveCode} Leave?`,
      message: `Apply for ${leaveCode} from ${startDate} to ${endDate}?`,
      confirmLabel: 'Yes, Submit',
      cancelLabel: 'No',
      successTitle: 'Leave Submitted',
      onConfirm: async () => {
        await apiRequest('/leaves/requests', {
          method: 'POST',
          body: { leaveCode, startDate, endDate, reason: reason.trim() },
        });
        setReason('');
        setPreview(null);
        await Promise.all([refetchBal(), refetchReqs()]);
        return `Your ${leaveCode} leave (${startDate} → ${endDate}) has been submitted for approval.`;
      },
    });
  };

  const cancelLeave = (r: LeaveReqVm) => {
    setFeedback(null);
    setFeedbackIsError(false);
    confirmAction({
      title: 'Cancel Leave Request?',
      message: `Cancel your pending ${r.leaveCode} leave (${r.startDate} → ${r.endDate})?`,
      confirmLabel: 'Yes, Cancel',
      cancelLabel: 'No',
      destructive: true,
      successTitle: 'Leave Cancelled',
      onConfirm: async () => {
        await apiRequest(`/leaves/requests/${r.id}/cancel`, { method: 'POST' });
        await Promise.all([refetchBal(), refetchReqs()]);
        return 'Your pending leave request was cancelled and your balance has been restored.';
      },
    });
  };

  const reviewLeave = async (id: string, decision: 'APPROVED' | 'REJECTED', rejectionReason?: string) => {
    await apiRequest(`/leaves/requests/${id}/review`, {
      method: 'PATCH',
      body: { decision, rejectionReason },
    });
    await Promise.all([
      refetchBal(),
      refetchReqs(),
      queryClient.invalidateQueries({ queryKey: ['attendance-daily'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard-manager'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard-hr'] }),
    ]);
  };

  const pendingApprovals = requests.filter(
    (r) => r.status === 'PENDING' && r.employeeId !== user?.employeeId,
  );

  return (
    <>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={[styles.content, { paddingBottom: Spacing.xxl + insets.bottom }]}
        keyboardShouldPersistTaps="handled"
      >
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
          <DatePickerField
            label="Start Date"
            value={startDate}
            onChange={(d) => {
              setStartDate(d);
              if (d > endDate) setEndDate(d);
            }}
          />
          <DatePickerField
            label="End Date"
            value={endDate}
            minDate={startDate}
            onChange={setEndDate}
          />
        </View>

        <TextInput
          value={reason}
          onChangeText={setReason}
          placeholder="Reason for leave (min 5 characters)..."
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

        {feedback ? (
          <View
            style={[
              styles.feedbackBox,
              { backgroundColor: feedbackIsError ? Colors.absentBg : Colors.presentBg },
            ]}
          >
            <Text
              style={[
                Typography.caption,
                { color: feedbackIsError ? Colors.absentInk : Colors.presentInk, fontWeight: '600' },
              ]}
            >
              {feedback}
            </Text>
          </View>
        ) : null}

        <View style={styles.dateRow}>
          <Pressable
            disabled={previewing || submitting}
            onPress={() => void runPreview()}
            style={[styles.secondaryBtn, (previewing || submitting) && { opacity: 0.6 }]}
          >
            <Text style={styles.secondaryBtnText}>
              {previewing ? 'Checking...' : 'Check Days'}
            </Text>
          </Pressable>
          <Pressable
            disabled={submitting}
            onPress={submitLeave}
            style={[styles.primaryBtn, submitting && { opacity: 0.6 }]}
          >
            <Text style={styles.primaryBtnText}>
              {submitting ? 'Submitting...' : 'Submit Leave'}
            </Text>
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
        {isHr ? (
          <LedgerCard style={styles.formCard}>
            <Text style={Typography.h3}>Add Company Holiday</Text>
            <TextInput
              value={holidayName}
              onChangeText={setHolidayName}
              placeholder="Holiday name (e.g. Christmas, Diwali)..."
              placeholderTextColor={Colors.inkMuted}
              style={styles.input}
            />
            <DatePickerField label="Holiday Date" value={holidayDate} onChange={setHolidayDate} />
            <View style={styles.chipRow}>
              <Pressable
                onPress={() => setHolidayOptional((v) => !v)}
                style={[styles.chip, holidayOptional && styles.chipActive]}
              >
                <Text style={[styles.chipText, holidayOptional && styles.chipTextActive]}>
                  {holidayOptional ? 'Optional / Restricted Holiday' : 'Mandatory Company Holiday'}
                </Text>
              </Pressable>
            </View>
            <Pressable onPress={addHoliday} style={styles.primaryBtn}>
              <Text style={styles.primaryBtnText}>Add Holiday</Text>
            </Pressable>
          </LedgerCard>
        ) : null}
        {holidays.length === 0 ? (
          <LedgerCard>
            <Text style={Typography.body}>No holidays listed for this year yet.</Text>
          </LedgerCard>
        ) : (
          holidays.map((h) => (
            <LedgerCard key={h.id} style={styles.histCard}>
              <View style={styles.histTop}>
                <Text style={[Typography.h3, styles.histTitle]}>{h.name}</Text>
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
              <Text style={[Typography.h3, Typography.tabular, styles.histTitle]}>
                {r.leaveCode} · {r.startDate} → {r.endDate}
              </Text>
              <StatusBadge
                label={r.status}
                tone={
                  r.status === 'APPROVED'
                    ? 'present'
                    : r.status === 'REJECTED'
                      ? 'absent'
                      : r.status === 'CANCELLED'
                        ? 'neutral'
                        : 'late'
                }
              />
            </View>
            <Text style={Typography.caption}>
              {r.totalDays} day(s)
              {r.sandwichDays > 0 ? ` (includes ${r.sandwichDays} sandwich day)` : ''}
            </Text>
            {r.status === 'PENDING' && r.employeeId === user?.employeeId ? (
              <Pressable onPress={() => cancelLeave(r)} style={styles.cancelReqBtn}>
                <Text style={styles.cancelReqText}>Cancel Request</Text>
              </Pressable>
            ) : null}
          </LedgerCard>
        ))}
      </View>
    </ScrollView>
    <ActionFeedbackModal {...modalProps} />
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.canvas },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl, gap: Spacing.md },
  feedbackBox: {
    borderRadius: Radii.badge,
    padding: Spacing.sm,
  },
  cancelReqBtn: {
    marginTop: Spacing.xs,
    alignSelf: 'flex-start',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: Radii.badge,
    borderWidth: 1,
    borderColor: Colors.absentInk,
    backgroundColor: Colors.absentBg,
  },
  cancelReqText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.absentInk,
  },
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
  histTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  histTitle: {
    flex: 1,
    flexShrink: 1,
  },
});
