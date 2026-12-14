import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Role } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { StatusBadge } from '../../src/components/StatusBadge';
import { apiRequest } from '../../src/services/apiClient';
import { useAuthStore } from '../../src/stores/authStore';

interface AuditLogVm {
  id: string;
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  createdAt: string;
}

const ENTITY_FILTERS = [
  'ALL',
  'EMPLOYEE',
  'LEAVE_REQUEST',
  'PAYROLL_RUN',
  'ATTENDANCE_RECORD',
  'ESS_REQUEST',
  'USER',
] as const;

export default function AuditLogsScreen() {
  const user = useAuthStore((s) => s.user);
  const activeRole = useAuthStore((s) => s.viewingAsRole) ?? user?.role ?? Role.EMPLOYEE;
  const isHr = activeRole === Role.HR_ADMIN || activeRole === Role.SUPER_ADMIN;
  const [entityFilter, setEntityFilter] = useState<(typeof ENTITY_FILTERS)[number]>('ALL');

  const { data: logs = [], isFetching, refetch } = useQuery({
    queryKey: ['audit-logs', entityFilter],
    enabled: isHr,
    queryFn: () => {
      const qs =
        entityFilter === 'ALL' ? '?limit=50' : `?limit=50&entityType=${encodeURIComponent(entityFilter)}`;
      return apiRequest<AuditLogVm[]>(`/audit-logs${qs}`);
    },
  });

  if (!isHr) {
    return (
      <View style={[styles.screen, styles.content]}>
        <LedgerCard>
          <Text style={Typography.h3}>HR / Super Admin Access Only</Text>
          <Text style={Typography.caption}>
            System audit logs are restricted to HR Admin and Super Admin accounts.
          </Text>
        </LedgerCard>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <LedgerCard style={styles.card}>
        <View style={styles.between}>
          <Text style={Typography.h2}>Audit Trail</Text>
          <Pressable onPress={() => void refetch()} style={styles.refreshBtn}>
            <Text style={styles.refreshText}>{isFetching ? 'Loading...' : 'Refresh'}</Text>
          </Pressable>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={styles.chipRow}>
            {ENTITY_FILTERS.map((f) => (
              <Pressable
                key={f}
                onPress={() => setEntityFilter(f)}
                style={[styles.chip, entityFilter === f && styles.chipActive]}
              >
                <Text style={[styles.chipText, entityFilter === f && styles.chipTextActive]}>
                  {f.replace('_', ' ')}
                </Text>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      </LedgerCard>

      <Text style={Typography.micro}>RECENT EVENTS ({logs.length})</Text>
      {logs.length === 0 ? (
        <LedgerCard>
          <Text style={Typography.body}>No audit events found for this filter.</Text>
        </LedgerCard>
      ) : (
        logs.map((log) => (
          <LedgerCard key={log.id} style={styles.card}>
            <View style={styles.between}>
              <Text style={[Typography.h3, styles.titleWrap]}>{log.action}</Text>
              <StatusBadge label={log.entityType} tone="neutral" />
            </View>
            <Text style={[Typography.caption, Typography.tabular]}>
              Entity ID: {log.entityId}
            </Text>
            <Text style={[Typography.caption, Typography.tabular]}>
              Actor: {log.actorUserId ?? 'SYSTEM'} · {new Date(log.createdAt).toLocaleString()}
            </Text>
          </LedgerCard>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.canvas },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl, gap: Spacing.md },
  card: { gap: Spacing.sm },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.sm },
  titleWrap: { flex: 1, flexShrink: 1 },
  chipRow: { flexDirection: 'row', gap: 6 },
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
  refreshBtn: {
    backgroundColor: Colors.surfaceSubtle,
    borderRadius: Radii.badge,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  refreshText: { fontSize: 12, fontWeight: '700', color: Colors.brandPrimary },
});
