import React, { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Stack, useRootNavigationState, useRouter, useSegments } from 'expo-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Colors } from '../src/theme/tokens';
import { LedgerHeader } from '../src/components/LedgerHeader';
import { useAuthStore } from '../src/stores/authStore';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 30_000,
    },
  },
});

function AuthNavigationGate() {
  const { user, isHydrated, hydrate } = useAuthStore();
  const segments = useSegments();
  const router = useRouter();
  const rootNavState = useRootNavigationState();

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (!isHydrated || !rootNavState?.key) return;

    const segs = segments as string[];
    const inAuthGroup = segs[0] === '(auth)';
    const onChangePass = segs[1] === 'change-password';

    if (!user && !inAuthGroup) {
      router.replace('/(auth)/login');
    } else if (user && user.mustChangePassword && !onChangePass) {
      router.replace('/(auth)/change-password');
    } else if (user && !user.mustChangePassword && inAuthGroup && segs[1] === 'login') {
      router.replace('/(tabs)');
    }
  }, [isHydrated, rootNavState?.key, user, segments, router]);

  return (
    <>
      <Stack
        screenOptions={{
          animation: 'slide_from_right',
          contentStyle: { backgroundColor: Colors.canvas },
          header: ({ options, navigation, back }) => (
            <LedgerHeader
              title={options.title ?? 'Sukhochaya HRMS'}
              subtitle="SUKHOCHAYA HRMS"
              canGoBack={Boolean(back)}
              onBack={() => navigation.goBack()}
            />
          ),
        }}
      >
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="modules/leave" options={{ title: 'Leave & Holidays' }} />
        <Stack.Screen name="modules/shifts" options={{ title: 'Shift Roster & Swaps' }} />
        <Stack.Screen name="modules/performance" options={{ title: 'Performance & KPIs' }} />
        <Stack.Screen name="modules/tasks" options={{ title: 'Tasks & Work Tracker' }} />
        <Stack.Screen name="modules/ess" options={{ title: 'HR Helpdesk (ESS)' }} />
        <Stack.Screen name="modules/inbox" options={{ title: 'Inbox & Circulars' }} />
        <Stack.Screen name="modules/recruitment" options={{ title: 'Recruitment' }} />
        <Stack.Screen name="modules/reports" options={{ title: 'Reports & Analytics' }} />
        <Stack.Screen name="modules/biometric-monitor" options={{ title: 'Biometric & Floor Monitor' }} />
        <Stack.Screen name="modules/attendance-actions" options={{ title: 'Attendance Correction' }} />
        <Stack.Screen name="modules/employee-create" options={{ title: 'Register Employee' }} />
        <Stack.Screen name="modules/employee/[id]" options={{ title: 'Employee Profile' }} />
        <Stack.Screen name="modules/payroll-admin" options={{ title: 'Payroll Run Cockpit' }} />
        <Stack.Screen name="modules/audit-logs" options={{ title: 'System Audit Logs' }} />
      </Stack>
      {!isHydrated ? (
        <View
          style={{
            position: 'absolute',
            inset: 0,
            backgroundColor: Colors.canvas,
            justifyContent: 'center',
            alignItems: 'center',
          }}
        >
          <ActivityIndicator size="large" color={Colors.brandPrimary} />
        </View>
      ) : null}
    </>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <StatusBar style="dark" />
        <AuthNavigationGate />
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
