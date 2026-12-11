import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Colors, Radii, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { apiRequest } from '../../src/services/apiClient';
import { useAuthStore, type SessionUser } from '../../src/stores/authStore';

export default function LoginScreen() {
  const router = useRouter();
  const setSession = useAuthStore((s) => s.setSession);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleLogin = async () => {
    setErrorMsg(null);
    if (identifier.trim().length < 3 || password.length < 6) {
      setErrorMsg('Enter your registered phone/email and password.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiRequest<{
        accessToken: string;
        refreshToken: string;
        user: SessionUser;
      }>('/auth/login', {
        method: 'POST',
        skipAuth: true,
        body: {
          identifier: identifier.trim(),
          password,
          deviceId: 'skc-mobile-device-01',
          deviceName: Platform.OS,
        },
      });
      await setSession(res);
      router.replace('/(tabs)');
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'Sign in failed. Verify your credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.container}
      >
        <View style={styles.brandHeader}>
          <View style={styles.monogram}>
            <Text style={styles.monogramText}>SKC</Text>
          </View>
          <Text style={Typography.micro}>SUKHOCHAYA TRADING PVT. LTD.</Text>
          <Text style={Typography.h1}>Workforce & Payroll Ledger</Text>
        </View>

        <LedgerCard style={styles.formCard}>
          <Text style={Typography.h2}>Employee Sign In</Text>

          <View style={styles.field}>
            <Text style={Typography.caption}>Phone (+91...) or Work Email</Text>
            <TextInput
              value={identifier}
              onChangeText={setIdentifier}
              placeholder="+919830000004"
              placeholderTextColor={Colors.inkMuted}
              autoCapitalize="none"
              keyboardType="email-address"
              style={styles.input}
            />
          </View>

          <View style={styles.field}>
            <Text style={Typography.caption}>Password</Text>
            <TextInput
              value={password}
              onChangeText={setPassword}
              placeholder="••••••••"
              placeholderTextColor={Colors.inkMuted}
              secureTextEntry
              style={styles.input}
            />
          </View>

          {errorMsg ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          ) : null}

          <Pressable
            disabled={loading}
            onPress={handleLogin}
            style={({ pressed }) => [
              styles.submitBtn,
              pressed && { backgroundColor: Colors.brandPressed },
              loading && { opacity: 0.65 },
            ]}
          >
            <Text style={styles.submitText}>
              {loading ? 'Signing in...' : 'Sign In'}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => router.push('/(auth)/mpin')}
            style={styles.mpinLink}
          >
            <Text style={styles.mpinLinkText}>Quick Sign In with MPIN →</Text>
          </Pressable>
        </LedgerCard>

        <Text style={[Typography.caption, styles.footer]}>
          Protected by role-based access & device binding
        </Text>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.canvas },
  container: { flex: 1, justifyContent: 'center', padding: Spacing.lg, gap: Spacing.xl },
  brandHeader: { gap: 6 },
  monogram: {
    width: 44,
    height: 44,
    borderRadius: Radii.control,
    backgroundColor: Colors.brandPrimary,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 4,
  },
  monogramText: { color: Colors.inkInverse, fontWeight: '700', fontSize: 14, letterSpacing: 1 },
  formCard: { gap: Spacing.md },
  field: { gap: 6 },
  input: {
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: Radii.control,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    fontSize: 15,
    color: Colors.inkPrimary,
    backgroundColor: Colors.surface,
  },
  errorBox: {
    backgroundColor: Colors.absentBg,
    borderRadius: Radii.badge,
    padding: Spacing.sm,
  },
  errorText: { color: Colors.absentInk, fontSize: 13, fontWeight: '600' },
  submitBtn: {
    backgroundColor: Colors.brandPrimary,
    borderRadius: Radii.control,
    paddingVertical: 14,
    alignItems: 'center',
    minHeight: 48,
    marginTop: 4,
  },
  submitText: { color: Colors.inkInverse, fontSize: 15, fontWeight: '700' },
  mpinLink: { alignItems: 'center', paddingVertical: 6 },
  mpinLinkText: { color: Colors.brandPrimary, fontSize: 13, fontWeight: '700' },
  footer: { textAlign: 'center' },
});
