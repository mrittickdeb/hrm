import React, { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Role } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { StatusBadge, type BadgeTone } from '../../src/components/StatusBadge';
import { ActionFeedbackModal, useActionFeedback } from '../../src/components/ActionConfirmModal';
import { apiRequest } from '../../src/services/apiClient';
import { useAuthStore } from '../../src/stores/authStore';

interface MonitorEntry {
  employeeId: string;
  employeeCode: string;
  name: string;
  workerCategory: string;
  status: string;
  firstIn: string | null;
  lastOut: string | null;
  lateByMinutes: number;
  overtimeMinutes: number;
}

function formatIstTime(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

interface DeviceVm {
  id: string;
  deviceCode: string;
  name: string;
  lastHeartbeat: string | null;
  isActive: boolean;
}

interface UnmappedVm {
  id: string;
  deviceCode: string;
  biometricUserId: string;
  punchTime: string;
}

interface EmployeeLite {
  id: string;
  firstName: string;
  lastName: string;
  employeeCode: string;
}

function toneForStatus(s: string): BadgeTone {
  if (s === 'PRESENT') return 'present';
  if (s === 'LATE' || s === 'HALF_DAY') return 'late';
  if (s === 'ABSENT' || s === 'MISSING_OUT_PUNCH') return 'absent';
  if (s === 'ON_LEAVE') return 'leave';
  return 'neutral';
}

export default function BiometricMonitorScreen() {
  const user = useAuthStore((s) => s.user);
  const viewingAsRole = useAuthStore((s) => s.viewingAsRole) ?? user?.role ?? Role.EMPLOYEE;
  const isHr = viewingAsRole === Role.HR_ADMIN || viewingAsRole === Role.SUPER_ADMIN;

  const [deviceCode, setDeviceCode] = useState('');
  const [deviceName, setDeviceName] = useState('');
  const [selectedMapEmp, setSelectedMapEmp] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [isErr, setIsErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const { confirmAction, showError, modalProps } = useActionFeedback();

  const { data: monitor, refetch, isRefetching } = useQuery({
    queryKey: ['live-monitor'],
    queryFn: () =>
      apiRequest<{ date: string; entries: MonitorEntry[] }>('/attendance/live-monitor'),
  });

  const { data: devices = [], refetch: refetchDevices } = useQuery({
    queryKey: ['biometric-devices'],
    enabled: isHr,
    queryFn: () => apiRequest<DeviceVm[]>('/biometric/devices'),
  });

  const { data: unmapped = [], refetch: refetchUnmapped } = useQuery({
    queryKey: ['biometric-unmapped'],
    enabled: isHr,
    queryFn: () => apiRequest<UnmappedVm[]>('/biometric/unmapped'),
  });

  const { data: orgMeta } = useQuery({
    queryKey: ['bio-org-meta'],
    enabled: isHr,
    queryFn: () =>
      apiRequest<{ locations: Array<{ id: string; code: string }> }>('/org/metadata'),
  });

  const { data: employees = [] } = useQuery({
    queryKey: ['bio-employees'],
    enabled: isHr,
    queryFn: () => apiRequest<EmployeeLite[]>('/employees'),
  });

  const registerDevice = () => {
    const locationId = orgMeta?.locations[0]?.id;
    if (!deviceCode.trim() || !deviceName.trim() || !locationId) {
      showError('Missing Details', 'Enter device code and scanner name.');
      return;
    }
    confirmAction({
      title: 'Register Biometric Device?',
      message: `Register scanner ${deviceCode.trim().toUpperCase()} (${deviceName.trim()})?`,
      confirmLabel: 'Yes, Register',
      cancelLabel: 'No',
      successTitle: 'Device Registered',
      onConfirm: async () => {
        const res = await apiRequest<{ device: DeviceVm; plainSecret: string }>('/biometric/devices', {
          method: 'POST',
          body: { deviceCode: deviceCode.trim(), name: deviceName.trim(), locationId },
        });
        setDeviceCode('');
        setDeviceName('');
        await refetchDevices();
        return `Registered ${res.device.deviceCode}. Copy secret once:\n${res.plainSecret}`;
      },
    });
  };

  const mapBiometricId = (bioUserId: string) => {
    const empId = selectedMapEmp[bioUserId] || employees[0]?.id;
    if (!empId) return;
    confirmAction({
      title: `Map Badge ${bioUserId}?`,
      message: 'Link this biometric badge ID to the selected employee and replay queued punches?',
      confirmLabel: 'Yes, Map',
      cancelLabel: 'No',
      successTitle: 'Mapped & Replayed',
      onConfirm: async () => {
        const res = await apiRequest<{ replayedCount: number }>(
          `/biometric/unmapped/${encodeURIComponent(bioUserId)}/map`,
          { method: 'POST', body: { employeeId: empId } },
        );
        await Promise.all([refetchUnmapped(), refetch()]);
        return `Mapped ID ${bioUserId} and replayed ${res.replayedCount} queued punch(es).`;
      },
    });
  };

  const uniqueUnmappedIds = Array.from(new Set(unmapped.map((u) => u.biometricUserId)));

  return (
    <>
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} />}
    >
      {msg ? (
        <LedgerCard style={{ backgroundColor: isErr ? Colors.absentBg : Colors.presentBg }}>
          <Text
            style={[
              Typography.caption,
              { color: isErr ? Colors.absentInk : Colors.presentInk, fontWeight: '600' },
            ]}
          >
            {msg}
          </Text>
        </LedgerCard>
      ) : null}

      {isHr ? (
        <>
          <Text style={Typography.micro}>BIOMETRIC DEVICES</Text>
          <LedgerCard style={styles.card}>
            <Text style={Typography.h3}>Register New Scanner</Text>
            <View style={styles.row}>
              <TextInput
                value={deviceCode}
                onChangeText={setDeviceCode}
                placeholder="GATE-01"
                style={[styles.input, { flex: 1 }]}
              />
              <TextInput
                value={deviceName}
                onChangeText={setDeviceName}
                placeholder="Main Gate eSSL"
                style={[styles.input, { flex: 2 }]}
              />
            </View>
            <Pressable onPress={registerDevice} style={styles.btn}>
              <Text style={styles.btnText}>Register Biometric Device</Text>
            </Pressable>
          </LedgerCard>

          {devices.map((d) => (
            <LedgerCard key={d.id} style={styles.card}>
              <View style={styles.row}>
                <Text style={Typography.h3}>
                  {d.deviceCode} · {d.name}
                </Text>
                <StatusBadge
                  label={d.lastHeartbeat ? 'ONLINE' : 'PENDING'}
                  tone={d.lastHeartbeat ? 'present' : 'late'}
                />
              </View>
              <Text style={[Typography.caption, Typography.tabular]}>
                Last sync: {d.lastHeartbeat ? new Date(d.lastHeartbeat).toLocaleString('en-IN') : 'Never'}
              </Text>
            </LedgerCard>
          ))}

          {uniqueUnmappedIds.length > 0 ? (
            <>
              <Text style={[Typography.micro, { marginTop: Spacing.sm }]}>
                UNMAPPED BIOMETRIC BADGE IDS
              </Text>
              {uniqueUnmappedIds.map((bioId) => {
                const chosen = selectedMapEmp[bioId] || employees[0]?.id || '';
                return (
                  <LedgerCard key={bioId} style={{ backgroundColor: Colors.lateBg, gap: 8 }}>
                    <Text style={[Typography.h3, { color: Colors.lateInk }]}>
                      Unmapped Scanner ID: {bioId}
                    </Text>
                    <View style={styles.chipRow}>
                      {employees.slice(0, 6).map((emp) => (
                        <Pressable
                          key={emp.id}
                          onPress={() =>
                            setSelectedMapEmp((prev) => ({ ...prev, [bioId]: emp.id }))
                          }
                          style={[styles.chip, chosen === emp.id && styles.chipActive]}
                        >
                          <Text
                            style={[styles.chipText, chosen === emp.id && styles.chipTextActive]}
                          >
                            {emp.firstName} ({emp.employeeCode.slice(-4)})
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                    <Pressable onPress={() => mapBiometricId(bioId)} style={styles.btn}>
                      <Text style={styles.btnText}>Map & Replay Punches</Text>
                    </Pressable>
                  </LedgerCard>
                );
              })}
            </>
          ) : null}
        </>
      ) : null}

      <Text style={[Typography.micro, { marginTop: Spacing.sm }]}>
        LIVE FLOOR ATTENDANCE ({monitor?.date ?? 'TODAY'})
      </Text>
      {(monitor?.entries ?? []).map((entry) => (
        <LedgerCard key={entry.employeeId} style={styles.card}>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={Typography.h3}>{entry.name}</Text>
              <Text style={[Typography.caption, Typography.tabular]}>
                {entry.employeeCode} · {entry.workerCategory}
              </Text>
            </View>
            <StatusBadge label={entry.status} tone={toneForStatus(entry.status)} />
          </View>
          <View style={styles.punchStrip}>
            <Text style={[Typography.caption, Typography.tabular]}>
              In: <Text style={{ fontWeight: '700', color: Colors.inkPrimary }}>{formatIstTime(entry.firstIn)}</Text>
            </Text>
            <Text style={[Typography.caption, Typography.tabular]}>
              Out: <Text style={{ fontWeight: '700', color: Colors.inkPrimary }}>{formatIstTime(entry.lastOut)}</Text>
            </Text>
          </View>
          {entry.lateByMinutes > 0 || entry.overtimeMinutes > 0 ? (
            <Text style={[Typography.caption, Typography.tabular]}>
              {entry.lateByMinutes > 0 ? `Late: ${entry.lateByMinutes}m  ` : ''}
              {entry.overtimeMinutes > 0 ? `OT: +${entry.overtimeMinutes}m` : ''}
            </Text>
          ) : null}
        </LedgerCard>
      ))}
    </ScrollView>
    <ActionFeedbackModal {...modalProps} />
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.canvas },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl, gap: Spacing.sm },
  card: { gap: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  punchStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: Colors.canvas,
    borderRadius: Radii.badge,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: Radii.control,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    fontSize: 13,
    color: Colors.inkPrimary,
    backgroundColor: Colors.surface,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: Radii.badge,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: Colors.surface,
  },
  chipActive: { backgroundColor: Colors.brandPrimary, borderColor: Colors.brandPrimary },
  chipText: { fontSize: 11, fontWeight: '700', color: Colors.inkPrimary },
  chipTextActive: { color: Colors.inkInverse },
  btn: {
    backgroundColor: Colors.brandPrimary,
    borderRadius: Radii.control,
    paddingVertical: 10,
    alignItems: 'center',
  },
  btnText: { color: Colors.inkInverse, fontWeight: '700', fontSize: 13 },
});
