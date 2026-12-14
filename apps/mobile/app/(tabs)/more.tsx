import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Activity,
  Award,
  BarChart3,
  Bell,
  Briefcase,
  CalendarDays,
  CheckSquare,
  ChevronRight,
  Clock,
  FileCheck2,
  KeyRound,
  LifeBuoy,
  Lock,
  ShieldCheck,
  UserPlus,
  Wallet,
  type LucideIcon,
} from 'lucide-react-native';
import { Role } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { StatusBadge } from '../../src/components/StatusBadge';
import { ActionFeedbackModal, useActionFeedback } from '../../src/components/ActionConfirmModal';
import { useAuthStore } from '../../src/stores/authStore';

interface ModuleLinkItem {
  label: string;
  route: string;
  icon: LucideIcon;
}

export default function MoreScreen() {
  const router = useRouter();
  const { user, viewingAsRole, setViewingAsRole, clearSession } = useAuthStore();
  const activeRole = viewingAsRole ?? user?.role ?? Role.EMPLOYEE;
  const { confirmAction, modalProps } = useActionFeedback();

  const isHr = activeRole === Role.HR_ADMIN || activeRole === Role.SUPER_ADMIN;
  const isManagerOrHr = isHr || activeRole === Role.MANAGER;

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

  const selfServiceLinks: ModuleLinkItem[] = [
    { label: 'Leave Management & Holidays', route: '/modules/leave', icon: CalendarDays },
    { label: 'Shift Roster & Swaps', route: '/modules/shifts', icon: Clock },
    { label: 'Performance, KPIs & Recognition', route: '/modules/performance', icon: Award },
    { label: 'Task & Work Tracker', route: '/modules/tasks', icon: CheckSquare },
    { label: 'HR Helpdesk & Requests (ESS)', route: '/modules/ess', icon: LifeBuoy },
    { label: 'Notifications & HR Circulars', route: '/modules/inbox', icon: Bell },
    { label: 'Attendance Correction Request', route: '/modules/attendance-actions', icon: FileCheck2 },
  ];

  const managementLinks: ModuleLinkItem[] = [
    ...(isManagerOrHr
      ? [
          { label: 'Reports & Analytics (Excel/PDF)', route: '/modules/reports', icon: BarChart3 },
          { label: 'Live Floor & Biometric Monitor', route: '/modules/biometric-monitor', icon: Activity },
        ]
      : []),
    ...(isHr
      ? [
          { label: 'Recruitment & Onboarding', route: '/modules/recruitment', icon: Briefcase },
          { label: 'Register New Employee', route: '/modules/employee-create', icon: UserPlus },
          { label: 'Payroll Run & Lock Cockpit', route: '/modules/payroll-admin', icon: Wallet },
          { label: 'System Audit Logs', route: '/modules/audit-logs', icon: ShieldCheck },
        ]
      : []),
  ];

  const securityLinks: ModuleLinkItem[] = [
    { label: 'Configure Quick MPIN', route: '/(auth)/mpin', icon: KeyRound },
    { label: 'Change Account Password', route: '/(auth)/change-password', icon: Lock },
  ];

  const handleLogout = () => {
    confirmAction({
      title: 'Sign Out?',
      message: 'Are you sure you want to sign out of Sukhochaya HRMS?',
      confirmLabel: 'Yes, Sign Out',
      cancelLabel: 'No',
      destructive: true,
      onConfirm: async () => {
        await clearSession();
        router.replace('/(auth)/login');
      },
    });
  };

  const renderLinkList = (items: ModuleLinkItem[]) => (
    <View style={styles.moduleLinks}>
      {items.map((item, idx) => {
        const Icon = item.icon;
        const isLast = idx === items.length - 1;
        return (
          <Pressable
            key={item.route}
            onPress={() => router.push(item.route as never)}
            style={({ pressed }) => [
              styles.moduleRow,
              isLast && styles.moduleRowLast,
              pressed && { backgroundColor: Colors.surfaceSubtle },
            ]}
          >
            <View style={styles.rowLeft}>
              <Icon size={18} color={Colors.brandPrimary} />
              <Text style={Typography.body}>{item.label}</Text>
            </View>
            <ChevronRight size={17} color={Colors.inkMuted} />
          </Pressable>
        );
      })}
    </View>
  );

  return (
    <>
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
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
        <Text style={Typography.micro}>SELF-SERVICE & WORK</Text>
        {renderLinkList(selfServiceLinks)}
      </LedgerCard>

      {managementLinks.length > 0 ? (
        <LedgerCard style={styles.card}>
          <Text style={Typography.micro}>MANAGEMENT & HR</Text>
          {renderLinkList(managementLinks)}
        </LedgerCard>
      ) : null}

      <LedgerCard style={styles.card}>
        <Text style={Typography.micro}>ACCOUNT SECURITY</Text>
        {renderLinkList(securityLinks)}
      </LedgerCard>

      <Pressable
        onPress={handleLogout}
        style={({ pressed }) => [styles.logoutBtn, pressed && { opacity: 0.8 }]}
      >
        <Text style={styles.logoutText}>Sign Out</Text>
      </Pressable>
    </ScrollView>
    <ActionFeedbackModal {...modalProps} />
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.canvas },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl, gap: Spacing.md },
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
  moduleLinks: { marginTop: 2 },
  moduleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: Spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
    borderRadius: Radii.badge,
  },
  moduleRowLast: {
    borderBottomWidth: 0,
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    flex: 1,
  },
  logoutBtn: {
    marginTop: Spacing.sm,
    borderWidth: 1,
    borderColor: Colors.absentInk,
    borderRadius: Radii.control,
    paddingVertical: 14,
    alignItems: 'center',
    backgroundColor: Colors.absentBg,
  },
  logoutText: { color: Colors.absentInk, fontWeight: '700', fontSize: 15 },
});
