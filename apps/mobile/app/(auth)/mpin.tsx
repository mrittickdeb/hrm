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

export default function MpinScreen() {
  const router = useRouter();
  const { user, setSession } = useAuthStore();
  const isSetupMode = Boolean(user);

  const [identifier, setIdentifier] = useState('');
  const [pin, setPin] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async () => {
    setMsg(null);
    if (!/^\d{4,6}$/.test(pin)) {
      setMsg('MPIN must be 4 to 6 numeric digits.');
      return;
    }

    setLoading(true);
    try {
      if (isSetupMode) {
        await apiRequest('/auth/mpin/setup', {
          method: 'POST',
          body: { pin },
        });
        setMsg('Quick MPIN configured successfully.');
        router.back();
      } else {
        if (identifier.trim().length < 3) {
          setMsg('Enter your registered phone or email.');
          setLoading(false);
          return;
        }
        const res = await apiRequest<{
          accessToken: string;
          refreshToken: string;
          user: SessionUser;
        }>('/auth/mpin/login', {
          method: 'POST',
          skipAuth: true,
          body: {
            identifier: identifier.trim(),
            pin,
            deviceId: 'skc-mobile-device-01',
          },
        });
        await setSession(res);
        router.replace('/(tabs)');
      }
    } catch (err: any) {
      setMsg(err?.message ?? 'MPIN operation failed.');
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
        <LedgerCard style={styles.card}>
          <Text style={Typography.micro}>SUKHOCHAYA HRMS SECURITY</Text>
          <Text style={Typography.h1}>
            {isSetupMode ? 'Configure Quick MPIN' : 'Quick MPIN Sign In'}
          </Text>

          {!isSetupMode ? (
            <View style={styles.field}>
              <Text style={Typography.caption}>Phone (+91...) or Work Email</Text>
              <TextInput
                value={identifier}
                onChangeText={setIdentifier}
                placeholder="+919830000004"
                autoCapitalize="none"
                style={styles.input}
              />
            </View>
          ) : null}

          <View style={styles.field}>
            <Text style={Typography.caption}>4–6 Digit Numeric MPIN</Text>
            <TextInput
              value={pin}
              onChangeText={setPin}
              placeholder="••••"
              keyboardType="number-pad"
              maxLength={6}
              secureTextEntry
              style={[styles.input, Typography.tabular]}
            />
          </View>

          {msg ? <Text style={Typography.caption}>{msg}</Text> : null}

          <Pressable
            disabled={loading}
            onPress={() => void handleSubmit()}
            style={styles.btn}
          >
            <Text style={styles.btnText}>
              {loading ? 'Please wait...' : isSetupMode ? 'Save MPIN' : 'Unlock with MPIN'}
            </Text>
          </Pressable>

          <Pressable onPress={() => router.back()} style={styles.linkBtn}>
            <Text style={styles.linkText}>← Back</Text>
          </Pressable>
        </LedgerCard>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.canvas },
  container: { flex: 1, justifyContent: 'center', padding: Spacing.lg },
  card: { gap: Spacing.md },
  field: { gap: 6 },
  input: {
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: Radii.control,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    fontSize: 16,
    color: Colors.inkPrimary,
    backgroundColor: Colors.surface,
  },
  btn: {
    backgroundColor: Colors.brandPrimary,
    borderRadius: Radii.control,
    paddingVertical: 14,
    alignItems: 'center',
  },
  btnText: { color: Colors.inkInverse, fontWeight: '700', fontSize: 15 },
  linkBtn: { alignItems: 'center', paddingVertical: 6 },
  linkText: { color: Colors.brandPrimary, fontWeight: '700', fontSize: 13 },
});
