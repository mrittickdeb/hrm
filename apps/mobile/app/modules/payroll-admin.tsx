import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { PayrollRunStatus, formatInr } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { StatusBadge } from '../../src/components/StatusBadge';
import { ActionFeedbackModal, useActionFeedback } from '../../src/components/ActionConfirmModal';
import { apiRequest } from '../../src/services/apiClient';

interface PayrollRunVm {
  id: string;
  year: number;
  month: number;
  status: PayrollRunStatus;
  totalEmployees: number;
  totalGrossPaise: number;
  totalDeductionsPaise: number;
  totalNetPayPaise: number;
}

export default function PayrollAdminScreen() {
  const now = new Date();
  const [year, setYear] = useState(String(now.getUTCFullYear()));
  const [month, setMonth] = useState(String(now.getUTCMonth() + 1));
  const [utrRef, setUtrRef] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [isErr, setIsErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const { confirmAction, showError, modalProps } = useActionFeedback();

  const { data: runs = [], refetch } = useQuery({
    queryKey: ['payroll-runs'],
    queryFn: () => apiRequest<PayrollRunVm[]>('/payroll/runs'),
  });

  const triggerRun = () => {
    confirmAction({
      title: 'Run Monthly Payroll?',
      message: `Calculate payroll for ${String(month).padStart(2, '0')}/${year}?`,
      confirmLabel: 'Yes, Calculate',
      cancelLabel: 'No',
      successTitle: 'Payroll Calculated',
      onConfirm: async () => {
        const res = await apiRequest<{ warnings: Array<{ employeeCode: string; issue: string }> }>(
          '/payroll/runs',
          {
            method: 'POST',
            body: { year: Number(year), month: Number(month) },
          },
        );
        await refetch();
        if (res.warnings.length > 0) {
          const preview = res.warnings
            .slice(0, 5)
            .map((w) => `• ${w.employeeCode}: ${w.issue}`)
            .join('\n');
          const moreCount = res.warnings.length > 5 ? `\n(+${res.warnings.length - 5} more)` : '';
          return `Payroll calculated with ${res.warnings.length} warning(s):\n${preview}${moreCount}`;
        }
        return 'Payroll calculated cleanly!';
      },
    });
  };

  const lockRun = (r: PayrollRunVm) => {
    confirmAction({
      title: 'Lock Payroll & Release Payslips?',
      message: `Locking ${String(r.month).padStart(2, '0')}/${r.year} freezes attendance for that month and publishes payslips.`,
      confirmLabel: 'Yes, Lock Payroll',
      cancelLabel: 'No',
      destructive: true,
      successTitle: 'Payroll Locked',
      onConfirm: async () => {
        await apiRequest(`/payroll/runs/${r.id}/lock`, { method: 'POST' });
        await refetch();
        return 'Payroll locked and payslips released to employees.';
      },
    });
  };

  const markPaid = (r: PayrollRunVm) => {
    if (utrRef.trim().length < 3) {
      showError('Reference Required', 'Enter the Bank NEFT / UTR batch reference before marking paid.');
      return;
    }
    const refText = utrRef.trim();
    confirmAction({
      title: 'Mark Payroll Disbursed?',
      message: `Mark ${String(r.month).padStart(2, '0')}/${r.year} as PAID with ref "${refText}"?`,
      confirmLabel: 'Yes, Mark Paid',
      cancelLabel: 'No',
      successTitle: 'Disbursement Recorded',
      onConfirm: async () => {
        await apiRequest(`/payroll/runs/${r.id}/mark-paid`, {
          method: 'POST',
          body: { paymentReference: refText },
        });
        setUtrRef('');
        await refetch();
        return 'Payroll marked PAID and employees notified.';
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
      <LedgerCard style={styles.card}>
        <Text style={Typography.h2}>Run Monthly Payroll</Text>
        <View style={styles.row}>
          <TextInput value={year} onChangeText={setYear} keyboardType="numeric" style={[styles.input, { flex: 1 }]} />
          <TextInput value={month} onChangeText={setMonth} keyboardType="numeric" style={[styles.input, { flex: 1 }]} />
        </View>
        {msg ? (
          <Text style={[Typography.caption, { color: isErr ? Colors.absentInk : Colors.presentInk, fontWeight: '600' }]}>
            {msg}
          </Text>
        ) : null}
        <Pressable
          disabled={busy}
          onPress={triggerRun}
          style={[styles.primaryBtn, busy && { opacity: 0.6 }]}
        >
          <Text style={styles.primaryText}>{busy ? 'Working...' : 'Calculate & Preview Run'}</Text>
        </Pressable>
      </LedgerCard>

      <Text style={Typography.micro}>PAYROLL CYCLES</Text>
      {runs.map((r) => (
        <LedgerCard key={r.id} style={styles.card}>
          <View style={styles.between}>
            <Text style={[Typography.h3, Typography.tabular]}>
              {String(r.month).padStart(2, '0')}/{r.year} · {r.totalEmployees} staff
            </Text>
            <StatusBadge
              label={r.status}
              tone={r.status === 'PAID' || r.status === 'LOCKED' ? 'present' : 'late'}
            />
          </View>
          <Text style={[Typography.body, Typography.tabular]}>
            Gross: {formatInr(r.totalGrossPaise)} · Net: {formatInr(r.totalNetPayPaise)}
          </Text>

          {r.status === PayrollRunStatus.REVIEW ? (
            <Pressable onPress={() => lockRun(r)} style={styles.primaryBtn}>
              <Text style={styles.primaryText}>Lock Payroll & Release Payslips</Text>
            </Pressable>
          ) : null}

          {r.status === PayrollRunStatus.LOCKED ? (
            <View style={{ gap: 8 }}>
              <TextInput
                value={utrRef}
                onChangeText={setUtrRef}
                placeholder="Bank NEFT / UTR Batch Reference..."
                style={styles.input}
              />
              <Pressable onPress={() => markPaid(r)} style={styles.primaryBtn}>
                <Text style={styles.primaryText}>Mark Disbursed (PAID)</Text>
              </Pressable>
            </View>
          ) : null}
        </LedgerCard>
      ))}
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
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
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
  primaryBtn: {
    backgroundColor: Colors.brandPrimary,
    borderRadius: Radii.control,
    paddingVertical: 12,
    alignItems: 'center',
  },
  primaryText: { color: Colors.inkInverse, fontWeight: '700', fontSize: 14 },
});
