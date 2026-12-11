import React from 'react';
import { Tabs } from 'expo-router';
import { CalendarCheck2, LayoutDashboard, Users, Wallet, Menu } from 'lucide-react-native';
import { Role } from '@sukhochaya/shared';
import { Colors } from '../../src/theme/tokens';
import { useAuthStore } from '../../src/stores/authStore';
import { getTabsForRole } from '../../src/utils/roleTabs';

export default function TabsLayout() {
  const user = useAuthStore((s) => s.user);
  const viewingAsRole = useAuthStore((s) => s.viewingAsRole);
  const activeRole = viewingAsRole ?? user?.role ?? Role.EMPLOYEE;
  const tabs = getTabsForRole(activeRole);

  const byName = Object.fromEntries(tabs.map((t) => [t.name, t]));

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: Colors.surface },
        headerTitleStyle: { fontWeight: '700', color: Colors.inkPrimary },
        headerShadowVisible: false,
        tabBarStyle: {
          backgroundColor: Colors.surface,
          borderTopColor: Colors.border,
          borderTopWidth: 1,
          height: 62,
          paddingBottom: 8,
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
