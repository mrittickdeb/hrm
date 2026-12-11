import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { PayrollRunStatus, formatInr } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { StatusBadge } from '../../src/components/StatusBadge';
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

  const { data: runs = [], refetch } = useQuery({
    queryKey: ['payroll-runs'],
    queryFn: () => apiRequest<PayrollRunVm[]>('/payroll/runs'),
  });

  const triggerRun = async () => {
    setMsg(null);
    try {
      const res = await apiRequest<{ warnings: Array<{ employeeCode: string; issue: string }> }>(
        '/payroll/runs',
        {
          method: 'POST',
          body: { year: Number(year), month: Number(month) },
        },
      );
      setMsg(
        res.warnings.length > 0
          ? `Payroll calculated with ${res.warnings.length} warning(s)`
          : 'Payroll calculated cleanly!',
      );
      await refetch();
    } catch (err: any) {
      setMsg(err?.message ?? 'Payroll run failed');
    }
  };

  const lockRun = async (id: string) => {
    await apiRequest(`/payroll/runs/${id}/lock`, { method: 'POST' });
    setMsg('Payroll locked and attendance frozen for the month.');
    await refetch();
  };

  const markPaid = async (id: string) => {
    if (utrRef.trim().length < 3) {
      setMsg('Enter NEFT / UTR batch reference before marking paid.');
      return;
    }
    await apiRequest(`/payroll/runs/${id}/mark-paid`, {
      method: 'POST',
      body: { paymentReference: utrRef.trim() },
    });
    setUtrRef('');
    setMsg('Payroll marked PAID and employees notified.');
    await refetch();
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <LedgerCard style={styles.card}>
        <Text style={Typography.h2}>Run Monthly Payroll</Text>
        <View style={styles.row}>
          <TextInput value={year} onChangeText={setYear} keyboardType="numeric" style={[styles.input, { flex: 1 }]} />
          <TextInput value={month} onChangeText={setMonth} keyboardType="numeric" style={[styles.input, { flex: 1 }]} />
        </View>
        {msg ? <Text style={Typography.caption}>{msg}</Text> : null}
        <Pressable onPress={() => void triggerRun()} style={styles.primaryBtn}>
          <Text style={styles.primaryText}>Calculate & Preview Run</Text>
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
            <Pressable onPress={() => void lockRun(r.id)} style={styles.primaryBtn}>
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
              <Pressable onPress={() => void markPaid(r.id)} style={styles.primaryBtn}>
                <Text style={styles.primaryText}>Mark Disbursed (PAID)</Text>
              </Pressable>
            </View>
          ) : null}
        </LedgerCard>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.canvas },
  content: { padding: Spacing.lg, gap: Spacing.md },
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
