import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Clock } from 'lucide-react-native';
import { Role, daysInMonth, toIstDateString } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { LedgerKpiStrip } from '../../src/components/LedgerKpiStrip';
import { StatusBadge, type BadgeTone } from '../../src/components/StatusBadge';
import { AttendanceHeatmapCalendar } from '../../src/components/AttendanceHeatmapCalendar';
import { apiRequest } from '../../src/services/apiClient';
import { useAuthStore } from '../../src/stores/authStore';

interface DailyRow {
  id: string;
  employeeId: string;
  employeeName?: string | null;
  employeeCode?: string | null;
  attendanceDate: string;
  status: string;
  firstIn: string | null;
  lastOut: string | null;
  netWorkedMinutes: number;
  lateByMinutes?: number;
  earlyExitMinutes?: number;
  overtimeMinutes: number;
  isRegularized?: boolean;
  remarks?: string | null;
}

interface RawPunchVm {
  id: string;
  punchTime: string;
  source: string;
  isWithinGeofence: boolean | null;
  isIgnoredDuplicate: boolean;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

function formatIstTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function statusToTone(status: string): BadgeTone {
  if (status === 'PRESENT') return 'present';
  if (status === 'LATE' || status === 'HALF_DAY') return 'late';
  if (status === 'ABSENT' || status === 'MISSING_OUT_PUNCH') return 'absent';
  if (status === 'ON_LEAVE') return 'leave';
  return 'neutral';
}

export default function AttendanceScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const viewingAsRole = useAuthStore((s) => s.viewingAsRole) ?? user?.role ?? Role.EMPLOYEE;
  const isSupervisor = viewingAsRole !== Role.EMPLOYEE;

  const todayIst = toIstDateString(new Date());
  const currentYear = Number(todayIst.slice(0, 4));
  const currentMonth = Number(todayIst.slice(5, 7));

  const [viewYear, setViewYear] = useState(currentYear);
  const [viewMonth, setViewMonth] = useState(currentMonth);
  const [selectedDate, setSelectedDate] = useState<string | undefined>();
  const [inspectRow, setInspectRow] = useState<DailyRow | null>(null);

  const monthPad = String(viewMonth).padStart(2, '0');
  const startDate = `${viewYear}-${monthPad}-01`;
  const endDate = `${viewYear}-${monthPad}-${String(daysInMonth(viewYear, viewMonth)).padStart(2, '0')}`;

  const isCurrentMonth = viewYear === currentYear && viewMonth === currentMonth;

  const shiftMonth = (delta: number) => {
    let nextM = viewMonth + delta;
    let nextY = viewYear;
    if (nextM < 1) {
      nextM = 12;
      nextY -= 1;
    } else if (nextM > 12) {
      nextM = 1;
      nextY += 1;
    }
    if (nextY > currentYear || (nextY === currentYear && nextM > currentMonth)) {
      return;
    }
    setSelectedDate(undefined);
    setViewYear(nextY);
    setViewMonth(nextM);
  };

  const { data = [], isLoading } = useQuery({
    queryKey: ['attendance-daily', viewYear, viewMonth],
    queryFn: () =>
      apiRequest<DailyRow[]>(
        `/attendance/daily?startDate=${startDate}&endDate=${endDate}`,
      ),
  });

  const { data: punches = [], isLoading: punchesLoading } = useQuery({
    queryKey: ['attendance-punches', inspectRow?.employeeId, inspectRow?.attendanceDate],
    enabled: Boolean(inspectRow),
    queryFn: () =>
      apiRequest<RawPunchVm[]>(
        `/attendance/punches?date=${inspectRow!.attendanceDate}&employeeId=${inspectRow!.employeeId}`,
      ),
  });

  const stats = useMemo(() => {
    let present = 0;
    let late = 0;
    let half = 0;
    let leave = 0;
    for (const r of data) {
      if (r.status === 'PRESENT') present += 1;
      else if (r.status === 'LATE') late += 1;
      else if (r.status === 'HALF_DAY') half += 1;
      else if (r.status === 'ON_LEAVE') leave += 1;
    }
    return { present, late, half, leave };
  }, [data]);

  const filteredRows = selectedDate
    ? data.filter((d) => d.attendanceDate === selectedDate)
    : data;

  return (
    <View style={styles.screen}>
      <FlashList
        data={filteredRows}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          <View style={styles.header}>
            <LedgerCard style={styles.monthBar} padded={false}>
              <Pressable onPress={() => shiftMonth(-1)} hitSlop={10} style={styles.monthNavBtn}>
                <ChevronLeft size={18} color={Colors.inkPrimary} />
              </Pressable>
              <Text style={Typography.h2}>
                {MONTH_NAMES[viewMonth - 1]} {viewYear}
              </Text>
              <Pressable
                disabled={isCurrentMonth}
                onPress={() => shiftMonth(1)}
                hitSlop={10}
                style={[styles.monthNavBtn, isCurrentMonth && { opacity: 0.35 }]}
              >
                <ChevronRight size={18} color={Colors.inkPrimary} />
              </Pressable>
            </LedgerCard>

            <LedgerKpiStrip
              items={[
                { key: 'p', label: 'PRESENT', value: stats.present, tone: Colors.presentInk },
                { key: 'l', label: 'LATE', value: stats.late, tone: Colors.lateInk },
                { key: 'h', label: 'HALF DAY', value: stats.half, tone: Colors.lateInk },
                { key: 'lv', label: 'LEAVE', value: stats.leave, tone: Colors.leaveInk },
              ]}
            />

            <AttendanceHeatmapCalendar
              year={viewYear}
              month={viewMonth}
              records={data}
              selectedDate={selectedDate}
              onSelectDate={(d) => setSelectedDate((prev) => (prev === d ? undefined : d))}
            />
            <Pressable
              onPress={() => router.push('/modules/attendance-actions')}
              style={styles.corrBtn}
            >
              <Text style={styles.corrBtnText}>Request Attendance Correction</Text>
            </Pressable>
            <Text style={Typography.micro}>
              {MONTH_NAMES[viewMonth - 1]?.toUpperCase()} {viewYear} CHECK-IN / OUT LOG{' '}
              {selectedDate ? `· ${selectedDate}` : ''}
            </Text>
          </View>
        }
        ListEmptyComponent={
          <LedgerCard>
            <Text style={Typography.body}>
              {isLoading
                ? 'Loading attendance records...'
                : `No attendance records found for ${MONTH_NAMES[viewMonth - 1]} ${viewYear}.`}
            </Text>
          </LedgerCard>
        }
        renderItem={({ item }) => {
          const hrs = Math.floor(item.netWorkedMinutes / 60);
          const mins = item.netWorkedMinutes % 60;
          return (
            <Pressable onPress={() => setInspectRow(item)}>
              <LedgerCard style={styles.rowCard}>
                <View style={styles.rowTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={[Typography.h3, Typography.tabular]}>
                      {item.attendanceDate}
                      {isSupervisor && item.employeeName ? ` · ${item.employeeName}` : ''}
                    </Text>
                    {isSupervisor && item.employeeCode ? (
                      <Text style={[Typography.caption, Typography.tabular]}>
                        {item.employeeCode}
                      </Text>
                    ) : null}
                  </View>
                  <StatusBadge label={item.status} tone={statusToTone(item.status)} />
                </View>

                <View style={styles.punchStrip}>
                  <Text style={[styles.punchCell, Typography.tabular]}>
                    In: <Text style={styles.punchTime}>{formatIstTime(item.firstIn)}</Text>
                  </Text>
                  <Text style={[styles.punchCell, Typography.tabular]}>
                    Out: <Text style={styles.punchTime}>{formatIstTime(item.lastOut)}</Text>
                  </Text>
                  <Text style={[styles.punchCell, Typography.tabular]}>
                    Net: <Text style={styles.punchTime}>{hrs}h {String(mins).padStart(2, '0')}m</Text>
                  </Text>
                </View>

                <View style={styles.rowMeta}>
                  {item.lateByMinutes && item.lateByMinutes > 0 ? (
                    <Text style={[Typography.caption, Typography.tabular, { color: Colors.lateInk }]}>
                      Late: {item.lateByMinutes}m
                    </Text>
                  ) : null}
                  {item.overtimeMinutes > 0 ? (
                    <Text style={[Typography.caption, Typography.tabular, { color: Colors.brandAccent }]}>
                      OT: +{item.overtimeMinutes}m
                    </Text>
                  ) : null}
                  {item.isRegularized ? (
                    <Text style={[Typography.caption, { color: Colors.leaveInk }]}>Regularized</Text>
                  ) : null}
                  <Text style={[Typography.caption, { color: Colors.brandPrimary, marginLeft: 'auto' }]}>
                    Punch Log →
                  </Text>
                </View>
                {item.remarks ? (
                  <Text style={Typography.caption}>{item.remarks}</Text>
                ) : null}
              </LedgerCard>
            </Pressable>
          );
        }}
      />

      <Modal
        visible={Boolean(inspectRow)}
        transparent
        animationType="fade"
        onRequestClose={() => setInspectRow(null)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setInspectRow(null)}>
          <Pressable style={styles.modalSheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={Typography.micro}>ATTENDANCE PUNCH DETAILS</Text>
                <Text style={[Typography.h2, Typography.tabular]}>
                  {inspectRow?.attendanceDate}
                  {inspectRow?.employeeName ? ` · ${inspectRow.employeeName}` : ''}
                </Text>
              </View>
              {inspectRow ? (
                <StatusBadge label={inspectRow.status} tone={statusToTone(inspectRow.status)} />
              ) : null}
            </View>

            <View style={styles.summaryRow}>
              <View style={styles.summaryBox}>
                <Text style={Typography.micro}>FIRST IN</Text>
                <Text style={[Typography.h3, Typography.tabular]}>
                  {formatIstTime(inspectRow?.firstIn)}
                </Text>
              </View>
              <View style={styles.summaryBox}>
                <Text style={Typography.micro}>LAST OUT</Text>
                <Text style={[Typography.h3, Typography.tabular]}>
                  {formatIstTime(inspectRow?.lastOut)}
                </Text>
              </View>
            </View>

            <Text style={Typography.micro}>INDIVIDUAL PUNCH LOG</Text>
            {punchesLoading ? (
              <ActivityIndicator color={Colors.brandPrimary} />
            ) : punches.length === 0 ? (
              <Text style={Typography.caption}>
                No raw mobile/biometric punches recorded (status may be from leave or manual HR entry).
              </Text>
            ) : (
              <ScrollView style={{ maxHeight: 220 }} contentContainerStyle={{ gap: 6 }}>
                {punches.map((p, idx) => (
                  <View key={p.id} style={styles.punchLogRow}>
                    <Clock size={14} color={Colors.brandPrimary} />
                    <Text style={[Typography.body, Typography.tabular, { flex: 1 }]}>
                      #{idx + 1} · {formatIstTime(p.punchTime)}
                    </Text>
                    <Text style={Typography.caption}>
                      {p.source.replace('_', ' ')}
                      {p.isWithinGeofence === false ? ' · Outside Fence' : ''}
                    </Text>
                  </View>
                ))}
              </ScrollView>
            )}

            <Pressable onPress={() => setInspectRow(null)} style={styles.modalCloseBtn}>
              <Text style={styles.modalCloseText}>Close</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.canvas },
  listContent: { padding: Spacing.lg, paddingBottom: Spacing.xxl },
  header: { gap: Spacing.sm, marginBottom: Spacing.sm },
  monthBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  monthNavBtn: {
    width: 34,
    height: 34,
    borderRadius: Radii.control,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  corrBtn: {
    borderWidth: 1,
    borderColor: Colors.brandPrimary,
    borderRadius: Radii.control,
    paddingVertical: 10,
    alignItems: 'center',
    backgroundColor: Colors.surface,
  },
  corrBtnText: { color: Colors.brandPrimary, fontWeight: '700', fontSize: 13 },
  rowCard: { marginBottom: Spacing.sm, gap: 6 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: Spacing.sm },
  punchStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: Colors.canvas,
    borderRadius: Radii.badge,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
  },
  punchCell: { fontSize: 12, color: Colors.inkSecondary },
  punchTime: { fontWeight: '700', color: Colors.inkPrimary },
  rowMeta: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(21, 24, 30, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.lg,
  },
  modalSheet: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: Colors.surface,
    borderRadius: Radii.sheet,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  summaryRow: { flexDirection: 'row', gap: Spacing.sm, marginVertical: 4 },
  summaryBox: {
    flex: 1,
    backgroundColor: Colors.canvas,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.control,
    padding: Spacing.sm,
    gap: 2,
  },
  punchLogRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  modalCloseBtn: {
    marginTop: Spacing.sm,
    backgroundColor: Colors.brandPrimary,
    borderRadius: Radii.control,
    paddingVertical: 11,
    alignItems: 'center',
  },
  modalCloseText: { color: Colors.inkInverse, fontWeight: '700', fontSize: 14 },
});
