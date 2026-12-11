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
import { useAuthStore } from '../../src/stores/authStore';

export default function ChangePasswordScreen() {
  const router = useRouter();
  const { user, accessToken, refreshToken, setSession } = useAuthStore();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async () => {
    setMsg(null);
    setLoading(true);
    try {
      await apiRequest('/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      if (user && accessToken && refreshToken) {
        await setSession({
          accessToken,
          refreshToken,
          user: { ...user, mustChangePassword: false },
        });
      }
      router.replace('/(tabs)');
    } catch (err: any) {
      setMsg(err?.message ?? 'Could not update password.');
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
          <Text style={Typography.micro}>PASSWORD SECURITY</Text>
          <Text style={Typography.h1}>
            {user?.mustChangePassword ? 'Set Your New Password' : 'Change Password'}
          </Text>
          <Text style={Typography.caption}>
            Minimum 8 characters with uppercase, lowercase, and at least one number.
          </Text>

          <View style={styles.field}>
            <Text style={Typography.caption}>Current Password</Text>
            <TextInput
              value={currentPassword}
              onChangeText={setCurrentPassword}
              secureTextEntry
              style={styles.input}
            />
          </View>

          <View style={styles.field}>
            <Text style={Typography.caption}>New Password</Text>
            <TextInput
              value={newPassword}
              onChangeText={setNewPassword}
              secureTextEntry
              style={styles.input}
            />
          </View>

          {msg ? <Text style={[Typography.caption, { color: Colors.absentInk }]}>{msg}</Text> : null}

          <Pressable
            disabled={loading}
            onPress={() => void handleSubmit()}
            style={styles.btn}
          >
            <Text style={styles.btnText}>
              {loading ? 'Updating...' : 'Update Password'}
            </Text>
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
    fontSize: 15,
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
});
