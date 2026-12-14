import React, { useMemo, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react-native';
import { Colors, Radii, Spacing, Typography } from '../theme/tokens';

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;
const MONTHS = [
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

function parseYmd(ymd: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (match) {
    return {
      year: Number(match[1]),
      month: Number(match[2]) - 1,
      day: Number(match[3]),
    };
  }
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth(), day: now.getDate() };
}

function toYmd(year: number, month0: number, day: number): string {
  return `${year}-${String(month0 + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function formatReadable(ymd: string): string {
  const { year, month, day } = parseYmd(ymd);
  const shortMonth = MONTHS[month]?.slice(0, 3) ?? '';
  return `${String(day).padStart(2, '0')} ${shortMonth} ${year}`;
}

export interface DatePickerFieldProps {
  label: string;
  value: string;
  onChange: (ymd: string) => void;
  minDate?: string;
  maxDate?: string;
}

export function DatePickerField({ label, value, onChange, minDate, maxDate }: DatePickerFieldProps) {
  const parsed = parseYmd(value);
  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(parsed.year);
  const [viewMonth, setViewMonth] = useState(parsed.month);

  const todayYmd = useMemo(() => {
    const d = new Date();
    return toYmd(d.getFullYear(), d.getMonth(), d.getDate());
  }, []);

  const openModal = () => {
    const p = parseYmd(value);
    setViewYear(p.year);
    setViewMonth(p.month);
    setOpen(true);
  };

  const shiftMonth = (delta: number) => {
    let nextMonth = viewMonth + delta;
    let nextYear = viewYear;
    if (nextMonth < 0) {
      nextMonth = 11;
      nextYear -= 1;
    } else if (nextMonth > 11) {
      nextMonth = 0;
      nextYear += 1;
    }
    setViewMonth(nextMonth);
    setViewYear(nextYear);
  };

  const cells = useMemo(() => {
    const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const arr: Array<{ key: string; day: number | null; ymd: string | null }> = [];
    for (let i = 0; i < firstWeekday; i += 1) {
      arr.push({ key: `blank-${i}`, day: null, ymd: null });
    }
    for (let d = 1; d <= daysInMonth; d += 1) {
      arr.push({ key: `d-${d}`, day: d, ymd: toYmd(viewYear, viewMonth, d) });
    }
    return arr;
  }, [viewYear, viewMonth]);

  return (
    <>
      <Pressable
        onPress={openModal}
        style={({ pressed }) => [styles.field, pressed && { backgroundColor: Colors.surfaceSubtle }]}
      >
        <View style={styles.fieldTextWrap}>
          <Text style={styles.fieldLabel}>{label}</Text>
          <Text style={[styles.fieldValue, Typography.tabular]}>{formatReadable(value)}</Text>
        </View>
        <Calendar size={17} color={Colors.brandPrimary} />
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.calHeader}>
              <Pressable onPress={() => shiftMonth(-1)} hitSlop={10} style={styles.navBtn}>
                <ChevronLeft size={18} color={Colors.inkPrimary} />
              </Pressable>
              <Text style={Typography.h2}>
                {MONTHS[viewMonth]} {viewYear}
              </Text>
              <Pressable onPress={() => shiftMonth(1)} hitSlop={10} style={styles.navBtn}>
                <ChevronRight size={18} color={Colors.inkPrimary} />
              </Pressable>
            </View>

            <View style={styles.weekRow}>
              {WEEKDAYS.map((w) => (
                <Text key={w} style={styles.weekText}>
                  {w}
                </Text>
              ))}
            </View>

            <View style={styles.grid}>
              {cells.map((cell) => {
                if (!cell.day || !cell.ymd) {
                  return <View key={cell.key} style={styles.dayCell} />;
                }
                const isSelected = cell.ymd === value;
                const isToday = cell.ymd === todayYmd;
                const isDisabled = Boolean(
                  (minDate && cell.ymd < minDate) || (maxDate && cell.ymd > maxDate),
                );
                return (
                  <Pressable
                    key={cell.key}
                    disabled={isDisabled}
                    onPress={() => {
                      onChange(cell.ymd!);
                      setOpen(false);
                    }}
                    style={[
                      styles.dayCell,
                      isToday && !isSelected && styles.todayCell,
                      isSelected && styles.selectedCell,
                      isDisabled && styles.disabledCell,
                    ]}
                  >
                    <Text
                      style={[
                        styles.dayText,
                        Typography.tabular,
                        isSelected && styles.selectedDayText,
                        isDisabled && styles.disabledDayText,
                      ]}
                    >
                      {cell.day}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.footer}>
              <Pressable
                onPress={() => {
                  let chosen = todayYmd;
                  if (minDate && chosen < minDate) chosen = minDate;
                  if (maxDate && chosen > maxDate) chosen = maxDate;
                  onChange(chosen);
                  setOpen(false);
                }}
                style={styles.footerBtn}
              >
                <Text style={styles.todayBtnText}>Today</Text>
              </Pressable>
              <Pressable onPress={() => setOpen(false)} style={styles.footerBtn}>
                <Text style={styles.cancelBtnText}>Close</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  field: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.canvas,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: Radii.control,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    gap: Spacing.xs,
  },
  fieldTextWrap: {
    flex: 1,
  },
  fieldLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: Colors.inkMuted,
  },
  fieldValue: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.inkPrimary,
    marginTop: 2,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(21, 24, 30, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.lg,
  },
  sheet: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: Colors.surface,
    borderRadius: Radii.sheet,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  calHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  navBtn: {
    width: 34,
    height: 34,
    borderRadius: Radii.control,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekRow: {
    flexDirection: 'row',
  },
  weekText: {
    width: '14.28%',
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '700',
    color: Colors.inkMuted,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: '14.28%',
    height: 40,
    borderRadius: Radii.badge,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayCell: {
    borderWidth: 1,
    borderColor: Colors.brandPrimary,
  },
  selectedCell: {
    backgroundColor: Colors.brandPrimary,
  },
  disabledCell: {
    opacity: 0.35,
  },
  dayText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.inkPrimary,
  },
  selectedDayText: {
    color: Colors.inkInverse,
    fontWeight: '700',
  },
  disabledDayText: {
    color: Colors.inkMuted,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: Colors.divider,
    paddingTop: Spacing.sm,
  },
  footerBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  todayBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.brandPrimary,
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.inkSecondary,
  },
});
