import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Role } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { PayslipLedgerSheet, type PayslipViewModel } from '../../src/components/PayslipLedgerSheet';
import { apiRequest } from '../../src/services/apiClient';
import { useAuthStore } from '../../src/stores/authStore';
import { downloadAndShareBinary } from '../../src/utils/fileActions';

export default function PayrollScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const viewingAsRole = useAuthStore((s) => s.viewingAsRole) ?? user?.role ?? Role.EMPLOYEE;
  const isHr = viewingAsRole === Role.HR_ADMIN || viewingAsRole === Role.SUPER_ADMIN;
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadErr, setDownloadErr] = useState<string | null>(null);

  const { data = [], isLoading } = useQuery({
    queryKey: ['my-payslips'],
    queryFn: () => apiRequest<PayslipViewModel[]>('/payroll/my-payslips'),
  });

  const handleDownloadPdf = async (slip: PayslipViewModel) => {
    setDownloadErr(null);
    setDownloadingId(slip.id);
    try {
      await downloadAndShareBinary({
        apiPath: `/payroll/payslips/${slip.id}/pdf`,
        fileName: `sukhochaya-payslip-${slip.year}-${String(slip.month).padStart(2, '0')}.pdf`,
        mimeType: 'application/pdf',
      });
    } catch (err: any) {
      setDownloadErr(err?.message ?? 'Could not download payslip PDF');
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {isHr ? (
        <Pressable onPress={() => router.push('/modules/payroll-admin')} style={styles.cockpitBtn}>
          <Text style={styles.cockpitText}>Open HR Payroll Run & Lock Cockpit →</Text>
        </Pressable>
      ) : null}
      <Text style={Typography.micro}>OFFICIAL STATUTORY PAYSLIPS</Text>
      {downloadErr ? (
        <LedgerCard style={{ backgroundColor: Colors.absentBg }}>
          <Text style={[Typography.caption, { color: Colors.absentInk }]}>{downloadErr}</Text>
        </LedgerCard>
      ) : null}
      {isLoading ? (
        <LedgerCard>
          <Text style={Typography.body}>Loading payslips...</Text>
        </LedgerCard>
      ) : data.length === 0 ? (
        <LedgerCard>
          <Text style={Typography.body}>No locked payslips available yet.</Text>
        </LedgerCard>
      ) : (
        data.map((slip) => (
          <PayslipLedgerSheet
            key={slip.id}
            slip={slip}
            downloading={downloadingId === slip.id}
            onDownloadPdf={(s) => void handleDownloadPdf(s)}
          />
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.canvas },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl, gap: Spacing.md },
  cockpitBtn: {
    backgroundColor: Colors.brandPrimary,
    borderRadius: Radii.control,
    paddingVertical: 12,
    paddingHorizontal: Spacing.md,
    alignItems: 'center',
  },
  cockpitText: { color: Colors.inkInverse, fontWeight: '700', fontSize: 14 },
});
