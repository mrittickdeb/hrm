import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { AlertTriangle } from 'lucide-react-native';
import { Colors, Radii, Spacing, Typography } from '../theme/tokens';
import { LedgerCard } from './LedgerCard';
import { StatusBadge } from './StatusBadge';
import { ActionFeedbackModal, useActionFeedback } from './ActionConfirmModal';

export interface ApprovalActionCardProps {
  employeeName: string;
  employeeCode: string | null;
  requestTag: string; // e.g. "CL · 2.0 Days"
  dateRangeLabel: string;
  reason: string;
  deptConcurrentLeaves?: number;
  isSubmitting?: boolean;
  onApprove: () => Promise<void>;
  onReject: (reason: string) => Promise<void>;
}

export function ApprovalActionCard(props: ApprovalActionCardProps) {
  const [rejectMode, setRejectMode] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [localBusy, setLocalBusy] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const { confirmAction, modalProps } = useActionFeedback();

  const busy = Boolean(props.isSubmitting) || localBusy;

  const handleApprove = () => {
    if (busy) return;
    confirmAction({
      title: `Approve ${props.employeeName}?`,
      message: `${props.requestTag} · ${props.dateRangeLabel}`,
      confirmLabel: 'Yes, Approve',
      cancelLabel: 'No',
      successTitle: 'Approved',
      onConfirm: async () => {
        setErrMsg(null);
        setLocalBusy(true);
        try {
          await props.onApprove();
          return `${props.employeeName}'s request was approved.`;
        } finally {
          setLocalBusy(false);
        }
      },
    });
  };

  const handleRejectConfirm = () => {
    if (busy || rejectReason.trim().length < 3) return;
    const reasonText = rejectReason.trim();
    confirmAction({
      title: `Reject ${props.employeeName}?`,
      message: `${props.requestTag} (${props.dateRangeLabel}) will be rejected.`,
      confirmLabel: 'Yes, Reject',
      cancelLabel: 'No',
      destructive: true,
      successTitle: 'Rejected',
      onConfirm: async () => {
        setErrMsg(null);
        setLocalBusy(true);
        try {
          await props.onReject(reasonText);
          setRejectMode(false);
          setRejectReason('');
          return `${props.employeeName}'s request was rejected.`;
        } finally {
          setLocalBusy(false);
        }
      },
    });
  };

  return (
    <>
    <LedgerCard style={styles.card}>
      <View style={styles.topRow}>
        <View style={{ flex: 1 }}>
          <Text style={Typography.h3}>{props.employeeName}</Text>
          {props.employeeCode ? (
            <Text style={[Typography.caption, Typography.tabular]}>{props.employeeCode}</Text>
          ) : null}
        </View>
        <StatusBadge label={props.requestTag} tone="leave" />
      </View>

      <Text style={[Typography.body, Typography.tabular]}>{props.dateRangeLabel}</Text>
      <Text style={Typography.caption}>{props.reason}</Text>

      {props.deptConcurrentLeaves && props.deptConcurrentLeaves > 0 ? (
        <View style={styles.warningBox}>
          <AlertTriangle size={14} color={Colors.lateInk} />
          <Text style={styles.warningText}>
            Coverage alert: {props.deptConcurrentLeaves} teammate(s) already on leave in this period
          </Text>
        </View>
      ) : null}

      {errMsg ? (
        <View style={[styles.warningBox, { backgroundColor: Colors.absentBg }]}>
          <Text style={[styles.warningText, { color: Colors.absentInk }]}>{errMsg}</Text>
        </View>
      ) : null}

      {rejectMode ? (
        <View style={styles.rejectForm}>
          <TextInput
            value={rejectReason}
            onChangeText={setRejectReason}
            placeholder="Reason for rejection (mandatory)..."
            placeholderTextColor={Colors.inkMuted}
            style={styles.input}
          />
          <View style={styles.btnRow}>
            <Pressable
              disabled={busy}
              onPress={() => setRejectMode(false)}
              style={[styles.btn, styles.cancelBtn]}
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
            <Pressable
              disabled={busy || rejectReason.trim().length < 3}
              onPress={handleRejectConfirm}
              style={[styles.btn, styles.rejectBtn, busy && { opacity: 0.6 }]}
            >
              <Text style={styles.rejectText}>{busy ? 'Saving...' : 'Confirm Reject'}</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <View style={styles.btnRow}>
          <Pressable
            disabled={busy}
            onPress={() => setRejectMode(true)}
            style={[styles.btn, styles.rejectBtnOutline, busy && { opacity: 0.6 }]}
          >
            <Text style={styles.rejectTextOutline}>Reject</Text>
          </Pressable>
          <Pressable
            disabled={busy}
            onPress={handleApprove}
            style={[styles.btn, styles.approveBtn, busy && { opacity: 0.6 }]}
          >
            <Text style={styles.approveText}>{busy ? 'Saving...' : 'Approve'}</Text>
          </Pressable>
        </View>
      )}
    </LedgerCard>
    <ActionFeedbackModal {...modalProps} />
    </>
  );
}

const styles = StyleSheet.create({
  card: { gap: Spacing.sm },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: Spacing.sm },
  warningBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.lateBg,
    borderRadius: Radii.badge,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  warningText: { fontSize: 12, fontWeight: '600', color: Colors.lateInk, flex: 1 },
  rejectForm: { gap: Spacing.sm, marginTop: 4 },
  input: {
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: Radii.control,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    fontSize: 13,
    color: Colors.inkPrimary,
  },
  btnRow: { flexDirection: 'row', gap: Spacing.sm, marginTop: 4 },
  btn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: Radii.control,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  approveBtn: { backgroundColor: Colors.brandPrimary },
  approveText: { color: Colors.inkInverse, fontWeight: '700', fontSize: 14 },
  rejectBtnOutline: {
    borderWidth: 1,
    borderColor: Colors.absentInk,
    backgroundColor: Colors.surface,
  },
  rejectTextOutline: { color: Colors.absentInk, fontWeight: '700', fontSize: 14 },
  rejectBtn: { backgroundColor: Colors.absentInk },
  rejectText: { color: Colors.inkInverse, fontWeight: '700', fontSize: 14 },
  cancelBtn: { backgroundColor: Colors.surfaceSubtle },
  cancelText: { color: Colors.inkPrimary, fontWeight: '600', fontSize: 14 },
});
