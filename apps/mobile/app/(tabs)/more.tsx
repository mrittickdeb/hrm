import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Role } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { StatusBadge } from '../../src/components/StatusBadge';
import { useAuthStore } from '../../src/stores/authStore';

export default function MoreScreen() {
  const router = useRouter();
  const { user, viewingAsRole, setViewingAsRole, clearSession } = useAuthStore();

  const canSwitchRole =
    user?.role === Role.HR_ADMIN ||
    user?.role === Role.SUPER_ADMIN ||
    user?.role === Role.MANAGER;

  const availableRoles: Role[] =
    user?.role === Role.HR_ADMIN || user?.role === Role.SUPER_ADMIN
      ? [user.role, Role.MANAGER, Role.EMPLOYEE]
      : user?.role === Role.MANAGER
        ? [Role.MANAGER, Role.EMPLOYEE]
        : [Role.EMPLOYEE];

  const handleLogout = async () => {
    await clearSession();
    router.replace('/(auth)/login');
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <LedgerCard style={styles.card}>
        <Text style={Typography.micro}>SIGNED IN ACCOUNT</Text>
        <Text style={Typography.h2}>{user?.employeeCode ?? user?.id ?? 'Employee'}</Text>
        <StatusBadge label={`Role: ${user?.role ?? 'EMPLOYEE'}`} tone="present" />
      </LedgerCard>

      {canSwitchRole ? (
        <LedgerCard style={styles.card}>
          <Text style={Typography.micro}>CONTEXT SWITCHER</Text>
          <Text style={Typography.caption}>
            Switch between Management and Personal Self-Service view
          </Text>
          <View style={styles.chipRow}>
            {availableRoles.map((r) => {
              const active = viewingAsRole === r;
              return (
                <Pressable
                  key={r}
                  onPress={() => setViewingAsRole(r)}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{r}</Text>
                </Pressable>
              );
            })}
          </View>
        </LedgerCard>
      ) : null}

      <LedgerCard style={styles.card}>
        <Text style={Typography.micro}>WORKFORCE MODULES</Text>
        <View style={styles.moduleLinks}>
          <Pressable
            onPress={() => router.push('/modules/leave')}
            style={styles.moduleRow}
          >
            <Text style={Typography.body}>Leave Management & Holidays</Text>
            <Text style={Typography.caption}>Open →</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/modules/shifts')}
            style={styles.moduleRow}
          >
            <Text style={Typography.body}>Shift Roster & Swaps</Text>
            <Text style={Typography.caption}>Open →</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/modules/performance')}
            style={styles.moduleRow}
          >
            <Text style={Typography.body}>Performance, KPIs & Recognition</Text>
            <Text style={Typography.caption}>Open →</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/modules/tasks')}
            style={styles.moduleRow}
          >
            <Text style={Typography.body}>Task & Work Tracker</Text>
            <Text style={Typography.caption}>Open →</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/modules/ess')}
            style={styles.moduleRow}
          >
            <Text style={Typography.body}>HR Helpdesk & Requests (ESS)</Text>
            <Text style={Typography.caption}>Open →</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/modules/inbox')}
            style={styles.moduleRow}
          >
            <Text style={Typography.body}>Notifications & HR Circulars</Text>
            <Text style={Typography.caption}>Open →</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/modules/recruitment')}
            style={styles.moduleRow}
          >
            <Text style={Typography.body}>Recruitment & Onboarding</Text>
            <Text style={Typography.caption}>Open →</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/modules/reports')}
            style={styles.moduleRow}
          >
            <Text style={Typography.body}>Reports & Analytics (Excel/PDF)</Text>
            <Text style={Typography.caption}>Open →</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/modules/biometric-monitor')}
            style={styles.moduleRow}
          >
            <Text style={Typography.body}>Live Floor & Biometric Monitor</Text>
            <Text style={Typography.caption}>Open →</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/modules/attendance-actions')}
            style={styles.moduleRow}
          >
            <Text style={Typography.body}>Attendance Correction Request</Text>
            <Text style={Typography.caption}>Open →</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/modules/employee-create')}
            style={styles.moduleRow}
          >
            <Text style={Typography.body}>Register New Employee (HR)</Text>
            <Text style={Typography.caption}>Open →</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/modules/payroll-admin')}
            style={styles.moduleRow}
          >
            <Text style={Typography.body}>Payroll Run & Lock Cockpit (HR)</Text>
            <Text style={Typography.caption}>Open →</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/(auth)/mpin')}
            style={styles.moduleRow}
          >
            <Text style={Typography.body}>Configure Quick MPIN</Text>
            <Text style={Typography.caption}>Setup →</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/(auth)/change-password')}
            style={styles.moduleRow}
          >
            <Text style={Typography.body}>Change Account Password</Text>
            <Text style={Typography.caption}>Update →</Text>
          </Pressable>
        </View>
      </LedgerCard>

      <Pressable onPress={handleLogout} style={styles.logoutBtn}>
        <Text style={styles.logoutText}>Sign Out</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.canvas },
  content: { padding: Spacing.lg, gap: Spacing.md },
  card: { gap: Spacing.sm },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginTop: 4 },
  chip: {
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: Radii.badge,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: Colors.surface,
  },
  chipActive: {
    backgroundColor: Colors.brandPrimary,
    borderColor: Colors.brandPrimary,
  },
  chipText: { fontSize: 12, fontWeight: '700', color: Colors.inkPrimary },
  chipTextActive: { color: Colors.inkInverse },
  moduleLinks: { gap: Spacing.xs },
  moduleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  logoutBtn: {
    marginTop: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.absentInk,
    borderRadius: Radii.control,
    paddingVertical: 14,
    alignItems: 'center',
    backgroundColor: Colors.absentBg,
  },
  logoutText: { color: Colors.absentInk, fontWeight: '700', fontSize: 15 },
});
