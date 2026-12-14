import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Colors, Radii } from '../theme/tokens';

export type BadgeTone = 'present' | 'late' | 'absent' | 'leave' | 'neutral';

const TONE_MAP: Record<BadgeTone, { bg: string; ink: string }> = {
  present: { bg: Colors.presentBg, ink: Colors.presentInk },
  late: { bg: Colors.lateBg, ink: Colors.lateInk },
  absent: { bg: Colors.absentBg, ink: Colors.absentInk },
  leave: { bg: Colors.leaveBg, ink: Colors.leaveInk },
  neutral: { bg: Colors.neutralBg, ink: Colors.neutralInk },
};

export function StatusBadge({ label, tone = 'neutral' }: { label: string; tone?: BadgeTone }) {
  const palette = TONE_MAP[tone];
  return (
    <View
      accessibilityRole="text"
      accessibilityLabel={`Status ${label}`}
      style={[styles.badge, { backgroundColor: palette.bg }]}
    >
      <Text style={[styles.text, { color: palette.ink }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radii.badge,
    alignSelf: 'flex-start',
    flexShrink: 0,
  },
  text: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
});
