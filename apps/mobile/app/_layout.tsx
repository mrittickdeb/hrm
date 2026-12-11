import React, { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Slot, useRootNavigationState, useRouter, useSegments } from 'expo-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Colors } from '../src/theme/tokens';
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
      <Slot />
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
