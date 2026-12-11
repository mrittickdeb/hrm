import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { EssRequestCategory } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { StatusBadge } from '../../src/components/StatusBadge';
import { apiRequest } from '../../src/services/apiClient';

interface EssVm {
  id: string;
  category: string;
  subject: string;
  status: string;
  resolutionNote: string | null;
  createdAt: string;
}

export default function EssHelpdeskScreen() {
  const [category, setCategory] = useState<EssRequestCategory>(EssRequestCategory.SALARY_CERT);
  const [subject, setSubject] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const { data: requests = [], refetch } = useQuery({
    queryKey: ['ess-requests'],
    queryFn: () => apiRequest<EssVm[]>('/ess/requests'),
  });

  const submitRequest = async () => {
    if (subject.trim().length < 4) {
      setMsg('Enter at least 4 characters describing your request.');
      return;
    }
    setMsg(null);
    await apiRequest('/ess/requests', {
      method: 'POST',
      body: { category, subject: subject.trim() },
    });
    setSubject('');
    setMsg('HR request submitted');
    await refetch();
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <LedgerCard style={styles.card}>
        <Text style={Typography.h2}>Submit Request to HR</Text>
        <View style={styles.chipRow}>
          {[
            EssRequestCategory.SALARY_CERT,
            EssRequestCategory.ADVANCE,
            EssRequestCategory.UNIFORM,
            EssRequestCategory.PROFILE_UPDATE,
            EssRequestCategory.GRIEVANCE,
          ].map((c) => (
            <Pressable
              key={c}
              onPress={() => setCategory(c)}
              style={[styles.chip, category === c && styles.chipActive]}
            >
              <Text style={[styles.chipText, category === c && styles.chipTextActive]}>
                {c.replace('_', ' ')}
              </Text>
            </Pressable>
          ))}
        </View>
        <TextInput
          value={subject}
          onChangeText={setSubject}
          placeholder="Describe what you need from HR..."
          placeholderTextColor={Colors.inkMuted}
          style={styles.input}
        />
        {msg ? <Text style={Typography.caption}>{msg}</Text> : null}
        <Pressable onPress={() => void submitRequest()} style={styles.submitBtn}>
          <Text style={styles.submitText}>Submit HR Request</Text>
        </Pressable>
      </LedgerCard>

      <Text style={Typography.micro}>MY HR REQUESTS</Text>
      {requests.map((r) => (
        <LedgerCard key={r.id} style={styles.card}>
          <View style={styles.row}>
            <Text style={Typography.micro}>{r.category}</Text>
            <StatusBadge
              label={r.status}
              tone={
                r.status === 'RESOLVED'
                  ? 'present'
                  : r.status === 'REJECTED'
                    ? 'absent'
                    : 'late'
              }
            />
          </View>
          <Text style={Typography.h3}>{r.subject}</Text>
          {r.resolutionNote ? (
            <Text style={Typography.caption}>HR Note: {r.resolutionNote}</Text>
          ) : null}
        </LedgerCard>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.canvas },
  content: { padding: Spacing.lg, gap: Spacing.md },
  card: { gap: Spacing.sm },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: Radii.badge,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  chipActive: { backgroundColor: Colors.brandPrimary, borderColor: Colors.brandPrimary },
  chipText: { fontSize: 11, fontWeight: '700', color: Colors.inkPrimary },
  chipTextActive: { color: Colors.inkInverse },
  input: {
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: Radii.control,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    fontSize: 14,
    color: Colors.inkPrimary,
  },
  submitBtn: {
    backgroundColor: Colors.brandPrimary,
    borderRadius: Radii.control,
    paddingVertical: 12,
    alignItems: 'center',
  },
  submitText: { color: Colors.inkInverse, fontWeight: '700', fontSize: 14 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
