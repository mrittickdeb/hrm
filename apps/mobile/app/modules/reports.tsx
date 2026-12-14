import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { ReportFormat, ReportType, Role, formatInr } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { StatusBadge } from '../../src/components/StatusBadge';
import { ActionFeedbackModal, useActionFeedback } from '../../src/components/ActionConfirmModal';
import { apiRequest } from '../../src/services/apiClient';
import { useAuthStore } from '../../src/stores/authStore';
import { downloadAndShareBinary } from '../../src/utils/fileActions';

interface PayrollTrendItem {
  year: number;
  month: number;
  status: string;
  totalEmployees: number;
  totalGrossPaise: number;
  totalNetPayPaise: number;
}

interface ReportJobVm {
  id: string;
  reportType: ReportType;
  format: ReportFormat;
  status: string;
  createdAt: string;
}

const REPORT_GALLERY: Array<{ type: ReportType; label: string; desc: string; hrOnly?: boolean }> = [
  { type: ReportType.ATTENDANCE_MUSTER, label: 'Attendance Muster', desc: 'Present, Late, Half-Day, Leave & OT' },
  { type: ReportType.SALARY_REGISTER, label: 'Salary & PF/ESI Register', desc: 'Gross, EPF, ESIC, PT, TDS & Net Pay', hrOnly: true },
  { type: ReportType.OVERTIME, label: 'Overtime Register', desc: 'Factory & shift overtime hours summary' },
  { type: ReportType.PRODUCTIVITY, label: 'Productivity & KPIs', desc: 'Department completion & ratings' },
];

export default function ReportsAnalyticsScreen() {
  const user = useAuthStore((s) => s.user);
  const viewingAsRole = useAuthStore((s) => s.viewingAsRole) ?? user?.role ?? Role.EMPLOYEE;
  const isHr = viewingAsRole === Role.HR_ADMIN || viewingAsRole === Role.SUPER_ADMIN;

  const [format, setFormat] = useState<ReportFormat>(ReportFormat.XLSX);
  const [notice, setNotice] = useState<string | null>(null);
  const [isErr, setIsErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const { confirmAction, modalProps } = useActionFeedback();

  const { data: trend = [] } = useQuery({
    queryKey: ['payroll-trend'],
    enabled: isHr,
    queryFn: () => apiRequest<PayrollTrendItem[]>('/analytics/payroll-trend'),
  });

  const visibleReports = REPORT_GALLERY.filter((rep) => !rep.hrOnly || isHr);

  const { data: jobs = [], refetch } = useQuery({
    queryKey: ['report-jobs'],
    queryFn: () => apiRequest<ReportJobVm[]>('/reports/jobs'),
  });

  const generateReport = (reportType: ReportType, label: string) => {
    const now = new Date();
    confirmAction({
      title: `Generate ${label}?`,
      message: `Create ${format} export for ${String(now.getUTCMonth() + 1).padStart(2, '0')}/${now.getUTCFullYear()}?`,
      confirmLabel: 'Yes, Generate',
      cancelLabel: 'No',
      successTitle: 'Report Generated',
      onConfirm: async () => {
        await apiRequest('/reports/generate', {
          method: 'POST',
          body: {
            reportType,
            format,
            year: now.getUTCFullYear(),
            month: now.getUTCMonth() + 1,
          },
        });
        await refetch();
        return `${label} (${format}) is ready to download below.`;
      },
    });
  };

  const downloadJob = async (job: ReportJobVm) => {
    if (busy) return;
    setNotice(null);
    setIsErr(false);
    setBusy(true);
    try {
      const isXlsx = job.format === ReportFormat.XLSX;
      await downloadAndShareBinary({
        apiPath: `/reports/jobs/${job.id}/download`,
        fileName: `${job.reportType.toLowerCase()}.${isXlsx ? 'xlsx' : 'pdf'}`,
        mimeType: isXlsx
          ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          : 'application/pdf',
      });
    } catch (err: any) {
      setIsErr(true);
      setNotice(err?.message ?? 'Report download failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {isHr ? (
        <>
          <Text style={Typography.micro}>PAYROLL EXPENDITURE TREND</Text>
          {trend.length === 0 ? (
            <LedgerCard>
              <Text style={Typography.body}>No finalized payroll runs yet.</Text>
            </LedgerCard>
          ) : (
            trend.slice(-3).map((item) => (
              <LedgerCard key={`${item.year}-${item.month}`} style={styles.card}>
                <View style={styles.row}>
                  <Text style={[Typography.h3, Typography.tabular]}>
                    {String(item.month).padStart(2, '0')}/{item.year} · {item.totalEmployees} staff
                  </Text>
                  <StatusBadge label={item.status} tone="present" />
                </View>
                <Text style={[Typography.caption, Typography.tabular]}>
                  Gross: {formatInr(item.totalGrossPaise)} · Net: {formatInr(item.totalNetPayPaise)}
                </Text>
              </LedgerCard>
            ))
          )}
        </>
      ) : null}

      <View style={styles.formatRow}>
        <Text style={Typography.micro}>EXPORT FORMAT</Text>
        <View style={styles.chips}>
          {[ReportFormat.XLSX, ReportFormat.PDF].map((f) => (
            <Pressable
              key={f}
              onPress={() => setFormat(f)}
              style={[styles.chip, format === f && styles.chipActive]}
            >
              <Text style={[styles.chipText, format === f && styles.chipTextActive]}>{f}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      {notice ? (
        <LedgerCard style={{ backgroundColor: isErr ? Colors.absentBg : Colors.presentBg }}>
          <Text
            style={[
              Typography.body,
              { color: isErr ? Colors.absentInk : Colors.presentInk, fontWeight: '600' },
            ]}
          >
            {notice}
          </Text>
        </LedgerCard>
      ) : null}

      <Text style={Typography.micro}>REPORT GALLERY</Text>
      {visibleReports.map((rep) => (
        <LedgerCard key={rep.type} style={styles.card}>
          <Text style={Typography.h3}>{rep.label}</Text>
          <Text style={Typography.caption}>{rep.desc}</Text>
          <Pressable
            disabled={busy}
            onPress={() => generateReport(rep.type, rep.label)}
            style={[styles.genBtn, busy && { opacity: 0.6 }]}
          >
            <Text style={styles.genText}>Generate {format}</Text>
          </Pressable>
        </LedgerCard>
      ))}

      {jobs.length > 0 ? (
        <>
          <Text style={[Typography.micro, { marginTop: Spacing.sm }]}>RECENT EXPORTS</Text>
          {jobs.slice(0, 5).map((j) => (
            <LedgerCard key={j.id} style={styles.card}>
              <View style={styles.row}>
                <Text style={Typography.body}>
                  {j.reportType} ({j.format})
                </Text>
                <StatusBadge label={j.status} tone="present" />
              </View>
              {j.status === 'COMPLETED' ? (
                <Pressable onPress={() => void downloadJob(j)} style={styles.genBtn}>
                  <Text style={styles.genText}>Download & Share {j.format}</Text>
                </Pressable>
              ) : null}
            </LedgerCard>
          ))}
        </>
      ) : null}
    </ScrollView>
    <ActionFeedbackModal {...modalProps} />
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.canvas },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl, gap: Spacing.sm },
  card: { gap: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.sm },
  formatRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: Spacing.sm,
  },
  chips: { flexDirection: 'row', gap: 6 },
  chip: {
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: Radii.badge,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: Colors.surface,
  },
  chipActive: { backgroundColor: Colors.brandPrimary, borderColor: Colors.brandPrimary },
  chipText: { fontSize: 12, fontWeight: '700', color: Colors.inkPrimary },
  chipTextActive: { color: Colors.inkInverse },
  genBtn: {
    marginTop: 4,
    backgroundColor: Colors.brandPrimary,
    borderRadius: Radii.control,
    paddingVertical: 10,
    alignItems: 'center',
  },
  genText: { color: Colors.inkInverse, fontWeight: '700', fontSize: 13 },
});
