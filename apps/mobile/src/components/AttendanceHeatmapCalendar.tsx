import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { daysInMonth } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../theme/tokens';
import { LedgerCard } from './LedgerCard';

export interface HeatmapDayRecord {
  attendanceDate: string; // YYYY-MM-DD
  status: string;
}

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

function cellColors(status?: string): { bg: string; ink: string; code: string } {
  if (status === 'PRESENT') return { bg: Colors.presentBg, ink: Colors.presentInk, code: 'P' };
  if (status === 'LATE') return { bg: Colors.lateBg, ink: Colors.lateInk, code: 'L' };
  if (status === 'HALF_DAY') return { bg: Colors.lateBg, ink: Colors.lateInk, code: 'HD' };
  if (status === 'ON_LEAVE') return { bg: Colors.leaveBg, ink: Colors.leaveInk, code: 'LV' };
  if (status === 'ABSENT' || status === 'MISSING_OUT_PUNCH') {
    return { bg: Colors.absentBg, ink: Colors.absentInk, code: 'A' };
  }
  return { bg: Colors.surfaceSubtle, ink: Colors.inkMuted, code: '·' };
}

export function AttendanceHeatmapCalendar(props: {
  year: number;
  month: number;
  records: HeatmapDayRecord[];
  selectedDate?: string;
  onSelectDate?: (dateStr: string) => void;
}) {
  const totalDays = daysInMonth(props.year, props.month);
  const firstDayUtc = new Date(Date.UTC(props.year, props.month - 1, 1)).getUTCDay(); // 0=Sun..6=Sat
  const leadingBlanks = firstDayUtc === 0 ? 6 : firstDayUtc - 1; // Mon-first grid

  const byDate = new Map(props.records.map((r) => [r.attendanceDate, r.status]));
  const monthStr = String(props.month).padStart(2, '0');

  const cells: Array<{ day: number | null; dateStr: string | null }> = [];
  for (let i = 0; i < leadingBlanks; i++) cells.push({ day: null, dateStr: null });
  for (let d = 1; d <= totalDays; d++) {
    const dateStr = `${props.year}-${monthStr}-${String(d).padStart(2, '0')}`;
    cells.push({ day: d, dateStr });
  }

  return (
    <LedgerCard style={styles.card}>
      <View style={styles.weekHeader}>
        {WEEKDAYS.map((w, idx) => (
          <Text key={idx} style={styles.weekLabel}>
            {w}
          </Text>
        ))}
      </View>

      <View style={styles.grid}>
        {cells.map((cell, idx) => {
          if (!cell.day || !cell.dateStr) {
            return <View key={`blank-${idx}`} style={styles.cell} />;
          }
          const st = byDate.get(cell.dateStr);
          const palette = cellColors(st);
          const selected = props.selectedDate === cell.dateStr;
          return (
            <Pressable
              key={cell.dateStr}
              onPress={() => props.onSelectDate?.(cell.dateStr!)}
              style={[
                styles.cell,
                { backgroundColor: palette.bg },
                selected && styles.selectedCell,
              ]}
            >
              <Text style={[styles.dayNum, { color: palette.ink }]}>{cell.day}</Text>
              <Text style={[styles.dayCode, { color: palette.ink }]}>{palette.code}</Text>
            </Pressable>
          );
        })}
      </View>
    </LedgerCard>
  );
}

const styles = StyleSheet.create({
  card: { gap: Spacing.sm },
  weekHeader: { flexDirection: 'row' },
  weekLabel: {
    ...Typography.micro,
    flex: 1,
    textAlign: 'center',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  cell: {
    width: '13.2%',
    margin: '0.5%',
    aspectRatio: 1,
    borderRadius: Radii.badge,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedCell: {
    borderWidth: 2,
    borderColor: Colors.brandPrimary,
  },
  dayNum: { fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },
  dayCode: { fontSize: 9, fontWeight: '700' },
});
