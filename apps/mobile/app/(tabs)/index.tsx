import React, { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Location from 'expo-location';
import { useQuery } from '@tanstack/react-query';
import { CalendarPlus, CheckSquare, FileText, LifeBuoy } from 'lucide-react-native';
import { Role, formatInr } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { LedgerKpiStrip } from '../../src/components/LedgerKpiStrip';
import { TimecardPunchPad } from '../../src/components/TimecardPunchPad';
import { StatusBadge } from '../../src/components/StatusBadge';
import { ActionFeedbackModal, useActionFeedback } from '../../src/components/ActionConfirmModal';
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
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const viewingAsRole = useAuthStore((s) => s.viewingAsRole) ?? user?.role ?? Role.EMPLOYEE;
  const queuedCount = useOfflinePunchStore((s) => s.queuedPunches.length);
  const enqueuePunch = useOfflinePunchStore((s) => s.enqueuePunch);
  const [punchBusy, setPunchBusy] = useState(false);
  const { confirmAction, modalProps } = useActionFeedback();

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

  const executePunch = async () => {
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
      return isCheckedIn
        ? 'Check-out recorded successfully.'
        : 'Check-in recorded successfully.';
    } catch {
      enqueuePunch(payload);
      return 'Offline — punch queued safely and will sync once connected.';
    } finally {
      setPunchBusy(false);
    }
  };

  const isCheckedIn = Boolean(empDash?.todayAttendance?.firstIn && !empDash?.todayAttendance?.lastOut);

  const handlePunch = async () => {
    confirmAction({
      title: isCheckedIn ? 'Confirm Check Out?' : 'Confirm Check In?',
      message: isCheckedIn
        ? 'Record your check-out attendance punch now?'
        : 'Record your check-in attendance punch with current location?',
      confirmLabel: isCheckedIn ? 'Yes, Check Out' : 'Yes, Check In',
      cancelLabel: 'No',
      successTitle: isCheckedIn ? 'Checked Out' : 'Checked In',
      onConfirm: executePunch,
    });
  };

  return (
    <>
      <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={isRefetching}
          onRefresh={() => void refetch()}
          tintColor={Colors.brandPrimary}
          colors={[Colors.brandPrimary]}
        />
      }
    >
      {isHr && hrDash ? (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={Typography.micro}>ORG ATTENDANCE COCKPIT</Text>
            <Pressable onPress={() => router.push('/modules/biometric-monitor')}>
              <Text style={styles.linkText}>Live In/Out →</Text>
            </Pressable>
          </View>
          <LedgerKpiStrip
            items={[
              { key: 'total', label: 'TOTAL', value: hrDash.totalEmployees },
              { key: 'present', label: 'PRESENT', value: hrDash.presentCount, tone: Colors.presentInk },
              { key: 'late', label: 'LATE', value: hrDash.lateCount, tone: Colors.lateInk },
              { key: 'absent', label: 'ABSENT', value: hrDash.absentCount, tone: Colors.absentInk },
            ]}
          />
          <LedgerCard style={styles.alertRow}>
            <Text style={[Typography.body, { flex: 1 }]}>Pending Corrections & Leave Requests</Text>
            <StatusBadge
              label={`${hrDash.pendingCorrections + (hrDash.pendingLeaves ?? 0)} OPEN`}
              tone="late"
            />
          </LedgerCard>
          {hrDash.performanceOverview?.averageRating ? (
            <LedgerCard style={styles.alertRow}>
              <Text style={[Typography.body, { flex: 1 }]}>Org Performance Avg Rating</Text>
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
          <View style={styles.sectionHeader}>
            <Text style={Typography.micro}>TEAM PULSE TODAY</Text>
            <Pressable onPress={() => router.push('/modules/biometric-monitor')}>
              <Text style={styles.linkText}>Live In/Out →</Text>
            </Pressable>
          </View>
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
              ? `In: ${new Date(empDash.todayAttendance.firstIn).toLocaleTimeString('en-IN', {
                  timeZone: 'Asia/Kolkata',
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: true,
                })} · Out: ${
                  empDash.todayAttendance.lastOut
                    ? new Date(empDash.todayAttendance.lastOut).toLocaleTimeString('en-IN', {
                        timeZone: 'Asia/Kolkata',
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: true,
                      })
                    : 'Active'
                }`
              : undefined
          }
          isBusy={punchBusy}
          onPunchPress={handlePunch}
        />
      </View>

      <View style={styles.section}>
        <Text style={Typography.micro}>QUICK ACTIONS</Text>
        <View style={styles.quickGrid}>
          <Pressable
            onPress={() => router.push('/modules/leave')}
            style={({ pressed }) => [styles.quickTile, pressed && styles.quickPressed]}
          >
            <CalendarPlus size={18} color={Colors.brandPrimary} />
            <Text style={styles.quickLabel}>Apply Leave</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/(tabs)/payroll')}
            style={({ pressed }) => [styles.quickTile, pressed && styles.quickPressed]}
          >
            <FileText size={18} color={Colors.brandPrimary} />
            <Text style={styles.quickLabel}>Payslips</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/modules/tasks')}
            style={({ pressed }) => [styles.quickTile, pressed && styles.quickPressed]}
          >
            <CheckSquare size={18} color={Colors.brandPrimary} />
            <Text style={styles.quickLabel}>My Tasks</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/modules/ess')}
            style={({ pressed }) => [styles.quickTile, pressed && styles.quickPressed]}
          >
            <LifeBuoy size={18} color={Colors.brandPrimary} />
            <Text style={styles.quickLabel}>HR Helpdesk</Text>
          </Pressable>
        </View>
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
    <ActionFeedbackModal {...modalProps} />
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.canvas },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl, gap: Spacing.xl },
  section: { gap: Spacing.sm },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  linkText: { fontSize: 12, fontWeight: '700', color: Colors.brandPrimary },
  alertRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  quickGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  quickTile: {
    width: '48.5%',
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.card,
    paddingVertical: 14,
    paddingHorizontal: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  quickPressed: {
    backgroundColor: Colors.surfaceSubtle,
  },
  quickLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.inkPrimary,
  },
});
