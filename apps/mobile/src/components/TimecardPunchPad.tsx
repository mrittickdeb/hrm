import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { MapPin, Clock, WifiOff } from 'lucide-react-native';
import { Colors, Radii, Spacing, Typography } from '../theme/tokens';
import { LedgerCard } from './LedgerCard';
import { StatusBadge } from './StatusBadge';

export interface TimecardPunchPadProps {
  shiftLabel: string;
  isCheckedIn: boolean;
  geofenceStatusText: string;
  isWithinGeofence: boolean;
  offlinePendingCount: number;
  lastPunchLabel?: string;
  isBusy?: boolean;
  onPunchPress: () => Promise<void>;
}

function formatIstClock(date: Date): string {
  return date.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

export function TimecardPunchPad(props: TimecardPunchPadProps) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const handlePress = async () => {
    try {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch {
      // Haptics unavailable on simulator/web
    }
    await props.onPunchPress();
  };

  return (
    <LedgerCard style={styles.wrapper}>
      <View style={styles.topRow}>
        <View style={styles.shiftMeta}>
          <Clock size={14} color={Colors.inkSecondary} />
          <Text style={Typography.caption}>{props.shiftLabel}</Text>
        </View>
        <StatusBadge
          label={props.isCheckedIn ? 'ON DUTY' : 'OFF DUTY'}
          tone={props.isCheckedIn ? 'present' : 'neutral'}
        />
      </View>

      <Text style={styles.clockText}>{formatIstClock(now)}</Text>
      {props.lastPunchLabel ? (
        <Text style={styles.lastPunch}>{props.lastPunchLabel}</Text>
      ) : null}

      <View style={styles.geoRow}>
        <MapPin
          size={14}
          color={props.isWithinGeofence ? Colors.presentInk : Colors.lateInk}
        />
        <Text
          style={[
            Typography.caption,
            { color: props.isWithinGeofence ? Colors.presentInk : Colors.lateInk },
          ]}
        >
          {props.geofenceStatusText}
        </Text>
      </View>

      {props.offlinePendingCount > 0 ? (
        <View style={styles.offlineBanner}>
          <WifiOff size={14} color={Colors.lateInk} />
          <Text style={styles.offlineText}>
            {props.offlinePendingCount} punch(es) saved offline · Will auto-sync when online
          </Text>
        </View>
      ) : null}

      <Pressable
        disabled={props.isBusy}
        onLongPress={handlePress}
        onPress={handlePress}
        style={({ pressed }) => [
          styles.punchBtn,
          props.isCheckedIn ? styles.checkoutBtn : styles.checkinBtn,
          pressed && styles.pressed,
          props.isBusy && styles.disabled,
        ]}
        accessibilityRole="button"
        accessibilityLabel={props.isCheckedIn ? 'Check out from shift' : 'Check in to shift'}
      >
        <Text style={styles.punchBtnLabel}>
          {props.isBusy
            ? 'Recording Punch...'
            : props.isCheckedIn
              ? 'Check Out Now'
              : 'Check In Now'}
        </Text>
        <Text style={styles.punchSubHint}>GPS + Timestamp Verified</Text>
      </Pressable>
    </LedgerCard>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: Spacing.sm,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  shiftMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  clockText: {
    ...Typography.display,
    fontSize: 32,
    lineHeight: 38,
    marginTop: 2,
  },
  lastPunch: {
    ...Typography.caption,
    fontVariant: ['tabular-nums'],
  },
  geoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.lateBg,
    borderRadius: Radii.badge,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    marginTop: 4,
  },
  offlineText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.lateInk,
    flex: 1,
  },
  punchBtn: {
    marginTop: Spacing.sm,
    borderRadius: Radii.control,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 54,
  },
  checkinBtn: {
    backgroundColor: Colors.brandPrimary,
  },
  checkoutBtn: {
    backgroundColor: Colors.inkPrimary,
  },
  pressed: {
    opacity: 0.9,
  },
  disabled: {
    opacity: 0.6,
  },
  punchBtnLabel: {
    color: Colors.inkInverse,
    fontSize: 16,
    fontWeight: '700',
  },
  punchSubHint: {
    color: '#D1FAE5',
    fontSize: 11,
    fontWeight: '500',
    marginTop: 2,
  },
});
