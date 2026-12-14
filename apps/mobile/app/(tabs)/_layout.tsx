import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Tabs, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Bell, CalendarCheck2, LayoutDashboard, Menu, Users, Wallet } from 'lucide-react-native';
import { Role } from '@sukhochaya/shared';
import { Colors, Radii, Spacing } from '../../src/theme/tokens';
import { LedgerHeader } from '../../src/components/LedgerHeader';
import { useAuthStore } from '../../src/stores/authStore';
import { getTabsForRole } from '../../src/utils/roleTabs';

function formatRolePill(role: Role): string {
  if (role === Role.SUPER_ADMIN) return 'ADMIN';
  if (role === Role.HR_ADMIN) return 'HR';
  if (role === Role.MANAGER) return 'MGR';
  return 'EMP';
}

export default function TabsLayout() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const user = useAuthStore((s) => s.user);
  const viewingAsRole = useAuthStore((s) => s.viewingAsRole);
  const activeRole = viewingAsRole ?? user?.role ?? Role.EMPLOYEE;
  const tabs = getTabsForRole(activeRole);

  const byName = Object.fromEntries(tabs.map((t) => [t.name, t]));
  const bottomPad = Math.max(insets.bottom, 8);

  return (
    <Tabs
      screenOptions={{
        header: ({ options }) => (
          <LedgerHeader
            title={options.title ?? 'Home'}
            subtitle="SUKHOCHAYA HRMS"
            rightSlot={
              <View style={styles.headerRight}>
                <View style={styles.rolePill}>
                  <Text style={styles.rolePillText}>{formatRolePill(activeRole)}</Text>
                </View>
                <Pressable
                  onPress={() => router.push('/modules/inbox')}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Notifications inbox"
                  style={({ pressed }) => [
                    styles.bellBtn,
                    pressed && { backgroundColor: Colors.surfaceSubtle },
                  ]}
                >
                  <Bell size={18} color={Colors.inkPrimary} />
                </Pressable>
              </View>
            }
          />
        ),
        tabBarStyle: {
          backgroundColor: Colors.surface,
          borderTopColor: Colors.border,
          borderTopWidth: 1,
          height: 58 + bottomPad,
          paddingBottom: bottomPad,
          paddingTop: 6,
        },
        tabBarActiveTintColor: Colors.brandPrimary,
        tabBarInactiveTintColor: Colors.inkSecondary,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: byName.index?.title ?? 'Home',
          tabBarIcon: ({ color, size }) => <LayoutDashboard size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="people"
        options={{
          title: byName.people?.title ?? 'Team',
          href: byName.people?.visible ? undefined : null,
          tabBarIcon: ({ color, size }) => <Users size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="attendance"
        options={{
          title: byName.attendance?.title ?? 'Attendance',
          tabBarIcon: ({ color, size }) => <CalendarCheck2 size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="payroll"
        options={{
          title: byName.payroll?.title ?? 'Pay',
          tabBarIcon: ({ color, size }) => <Wallet size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="more"
        options={{
          title: byName.more?.title ?? 'More',
          tabBarIcon: ({ color, size }) => <Menu size={size} color={color} />,
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  rolePill: {
    backgroundColor: Colors.brandSoft,
    borderRadius: Radii.badge,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  rolePillText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: Colors.brandPrimary,
  },
  bellBtn: {
    width: 34,
    height: 34,
    borderRadius: Radii.control,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
