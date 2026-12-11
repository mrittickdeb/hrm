import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { useQuery } from '@tanstack/react-query';
import { Colors, Radii, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { StatusBadge, type BadgeTone } from '../../src/components/StatusBadge';
import { AttendanceHeatmapCalendar } from '../../src/components/AttendanceHeatmapCalendar';
import { apiRequest } from '../../src/services/apiClient';

interface DailyRow {
  id: string;
  attendanceDate: string;
  status: string;
  firstIn: string | null;
  lastOut: string | null;
  netWorkedMinutes: number;
  overtimeMinutes: number;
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
  const now = new Date();
  const [selectedDate, setSelectedDate] = useState<string | undefined>();
  const { data = [], isLoading } = useQuery({
    queryKey: ['attendance-daily'],
    queryFn: () => apiRequest<DailyRow[]>('/attendance/daily'),
  });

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
            <AttendanceHeatmapCalendar
              year={now.getUTCFullYear()}
              month={now.getUTCMonth() + 1}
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
              DAILY ATTENDANCE REGISTER {selectedDate ? `(${selectedDate})` : ''}
            </Text>
          </View>
        }
        ListEmptyComponent={
          <LedgerCard>
            <Text style={Typography.body}>
              {isLoading ? 'Loading attendance records...' : 'No attendance records found for this period.'}
            </Text>
          </LedgerCard>
        }
        renderItem={({ item }) => {
          const hrs = Math.floor(item.netWorkedMinutes / 60);
          const mins = item.netWorkedMinutes % 60;
          return (
            <LedgerCard style={styles.rowCard}>
              <View style={styles.rowTop}>
                <Text style={[Typography.h3, Typography.tabular]}>{item.attendanceDate}</Text>
                <StatusBadge label={item.status} tone={statusToTone(item.status)} />
              </View>
              <View style={styles.rowMeta}>
                <Text style={[Typography.caption, Typography.tabular]}>
                  Net: {hrs}h {String(mins).padStart(2, '0')}m
                </Text>
                {item.overtimeMinutes > 0 ? (
                  <Text style={[Typography.caption, Typography.tabular, { color: Colors.brandAccent }]}>
                    OT: +{item.overtimeMinutes}m
                  </Text>
                ) : null}
              </View>
            </LedgerCard>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.canvas },
  listContent: { padding: Spacing.lg },
  header: { gap: Spacing.sm, marginBottom: Spacing.sm },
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
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowMeta: { flexDirection: 'row', gap: Spacing.lg },
});
