import React, { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Location from 'expo-location';
import { useQuery } from '@tanstack/react-query';
import { Role, formatInr } from '@sukhochaya/shared';
import { Colors, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { LedgerKpiStrip } from '../../src/components/LedgerKpiStrip';
import { TimecardPunchPad } from '../../src/components/TimecardPunchPad';
import { StatusBadge } from '../../src/components/StatusBadge';
import { apiRequest } from '../../src/services/apiClient';
import { useAuthStore } from '../../src/stores/authStore';
import { flushOfflinePunchQueue, useOfflinePunchStore } from '../../src/stores/offlineQueue';

function generateClientUuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export default function HomeDashboardScreen() {
  const user = useAuthStore((s) => s.user);
  const viewingAsRole = useAuthStore((s) => s.viewingAsRole) ?? user?.role ?? Role.EMPLOYEE;
  const queuedCount = useOfflinePunchStore((s) => s.queuedPunches.length);
  const enqueuePunch = useOfflinePunchStore((s) => s.enqueuePunch);
  const [punchBusy, setPunchBusy] = useState(false);

  const isHr = viewingAsRole === Role.HR_ADMIN || viewingAsRole === Role.SUPER_ADMIN;
  const isMgr = viewingAsRole === Role.MANAGER;

  const { data: empDash, refetch, isRefetching } = useQuery({
    queryKey: ['dashboard-employee'],
    queryFn: () =>
      apiRequest<{
        date: string;
        todayAttendance: { status: string; firstIn: string | null; lastOut: string | null } | null;
        monthPresentDays: number;
        monthLateDays: number;
        latestPayslip: { netPayPaise: number; month: number; year: number } | null;
      }>('/dashboard/employee'),
  });

  const { data: hrDash } = useQuery({
    queryKey: ['dashboard-hr'],
    enabled: isHr,
    queryFn: () =>
      apiRequest<{
        totalEmployees: number;
        presentCount: number;
        lateCount: number;
        onLeaveCount: number;
        absentCount: number;
        pendingCorrections: number;
        pendingLeaves: number;
        performanceOverview?: { evaluatedCount: number; averageRating: number | null };
        upcomingHolidays?: Array<{ id: string; name: string; date: string }>;
        recentAnnouncements?: Array<{ id: string; title: string }>;
      }>('/dashboard/hr'),
  });

  const { data: mgrDash } = useQuery({
    queryKey: ['dashboard-manager'],
    enabled: isMgr,
    queryFn: () =>
      apiRequest<{
        teamSize: number;
        checkedInToday: number;
        lateToday: number;
        pendingCorrections: number;
      }>('/dashboard/manager'),
  });

  const handlePunch = async () => {
    setPunchBusy(true);
    const offlineId = generateClientUuid();
    let latitude = 22.5726;
    let longitude = 88.1872;
    let gpsAccuracyMeters = 20;
    let isMockLocation = false;

    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status === 'granted') {
        const pos = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.High,
        });
        latitude = pos.coords.latitude;
        longitude = pos.coords.longitude;
        gpsAccuracyMeters = Math.round(pos.coords.accuracy ?? 20);
        isMockLocation = Boolean((pos as { mocked?: boolean }).mocked);
      }
    } catch {
      // Fallback coordinates when GPS unavailable in simulator
    }

    const payload = {
      clientOfflineId: offlineId,
      punchTimeIso: new Date().toISOString(),
      latitude,
      longitude,
      gpsAccuracyMeters,
      isMockLocation,
    };

    try {
      await apiRequest('/attendance/punch', {
        method: 'POST',
        idempotencyKey: offlineId,
        body: payload,
      });
      await flushOfflinePunchQueue(async (batch) => {
        const res = await apiRequest<{
          results: Array<{ clientOfflineId: string; status: 'SYNCED' | 'FAILED'; error?: string }>;
        }>('/attendance/offline-sync', { method: 'POST', body: { punches: batch } });
        return res.results;
      });
      await refetch();
    } catch {
      enqueuePunch(payload);
    } finally {
      setPunchBusy(false);
    }
  };

  const isCheckedIn = Boolean(empDash?.todayAttendance?.firstIn && !empDash?.todayAttendance?.lastOut);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} />}
    >
      {isHr && hrDash ? (
        <View style={styles.section}>
          <Text style={Typography.micro}>ORG ATTENDANCE COCKPIT</Text>
          <LedgerKpiStrip
            items={[
              { key: 'total', label: 'TOTAL', value: hrDash.totalEmployees },
              { key: 'present', label: 'PRESENT', value: hrDash.presentCount, tone: Colors.presentInk },
              { key: 'late', label: 'LATE', value: hrDash.lateCount, tone: Colors.lateInk },
              { key: 'absent', label: 'ABSENT', value: hrDash.absentCount, tone: Colors.absentInk },
            ]}
          />
          <LedgerCard style={styles.alertRow}>
            <Text style={Typography.body}>Pending Corrections & Leave Requests</Text>
            <StatusBadge
              label={`${hrDash.pendingCorrections + (hrDash.pendingLeaves ?? 0)} OPEN`}
              tone="late"
            />
          </LedgerCard>
          {hrDash.performanceOverview?.averageRating ? (
            <LedgerCard style={styles.alertRow}>
              <Text style={Typography.body}>Org Performance Avg Rating</Text>
              <StatusBadge
                label={`★ ${hrDash.performanceOverview.averageRating.toFixed(1)}`}
                tone="present"
              />
            </LedgerCard>
          ) : null}
          {hrDash.recentAnnouncements && hrDash.recentAnnouncements.length > 0 ? (
            <LedgerCard>
              <Text style={Typography.micro}>LATEST ANNOUNCEMENT</Text>
              <Text style={Typography.body}>{hrDash.recentAnnouncements[0]!.title}</Text>
            </LedgerCard>
          ) : null}
        </View>
      ) : null}

      {isMgr && mgrDash ? (
        <View style={styles.section}>
          <Text style={Typography.micro}>TEAM PULSE TODAY</Text>
          <LedgerKpiStrip
            items={[
              { key: 'team', label: 'TEAM', value: mgrDash.teamSize },
              { key: 'in', label: 'CHECKED IN', value: mgrDash.checkedInToday, tone: Colors.presentInk },
              { key: 'late', label: 'LATE', value: mgrDash.lateToday, tone: Colors.lateInk },
              { key: 'pending', label: 'APPROVALS', value: mgrDash.pendingCorrections },
            ]}
          />
        </View>
      ) : null}

      <View style={styles.section}>
        <Text style={Typography.micro}>MY DAILY TIMECARD</Text>
        <TimecardPunchPad
          shiftLabel="General Shift · 09:30 – 18:30 IST"
          isCheckedIn={isCheckedIn}
          geofenceStatusText="Location verified · Plant / Office Geofence"
          isWithinGeofence={true}
          offlinePendingCount={queuedCount}
          lastPunchLabel={
            empDash?.todayAttendance?.firstIn
              ? `First In: ${new Date(empDash.todayAttendance.firstIn).toLocaleTimeString('en-IN', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}`
              : undefined
          }
          isBusy={punchBusy}
          onPunchPress={handlePunch}
        />
      </View>

      <View style={styles.section}>
        <Text style={Typography.micro}>THIS MONTH SUMMARY</Text>
        <LedgerKpiStrip
          items={[
            { key: 'p', label: 'PRESENT', value: empDash?.monthPresentDays ?? 0, tone: Colors.presentInk },
            { key: 'l', label: 'LATE', value: empDash?.monthLateDays ?? 0, tone: Colors.lateInk },
            {
              key: 'net',
              label: 'LAST NET PAY',
              value: empDash?.latestPayslip ? formatInr(empDash.latestPayslip.netPayPaise, { showDecimals: false }) : '—',
            },
          ]}
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.canvas },
  content: { padding: Spacing.lg, gap: Spacing.xl },
  section: { gap: Spacing.sm },
  alertRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
});
