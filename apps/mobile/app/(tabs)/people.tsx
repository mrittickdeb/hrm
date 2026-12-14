import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { useQuery } from '@tanstack/react-query';
import { Role } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { StatusBadge } from '../../src/components/StatusBadge';
import { apiRequest } from '../../src/services/apiClient';
import { useAuthStore } from '../../src/stores/authStore';

interface EmployeeListItem {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  workerCategory: string;
  employmentStatus: string;
}

export default function PeopleScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const viewingAsRole = useAuthStore((s) => s.viewingAsRole) ?? user?.role ?? Role.EMPLOYEE;
  const isHr = viewingAsRole === Role.HR_ADMIN || viewingAsRole === Role.SUPER_ADMIN;
  const [search, setSearch] = useState('');
  const { data = [], refetch, isRefetching } = useQuery({
    queryKey: ['employees', search],
    queryFn: () =>
      apiRequest<EmployeeListItem[]>(
        `/employees${search.trim() ? `?search=${encodeURIComponent(search.trim())}` : ''}`,
      ),
  });

  return (
    <View style={styles.screen}>
      <View style={styles.searchWrap}>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search name or SKC employee ID..."
          placeholderTextColor={Colors.inkMuted}
          style={styles.searchInput}
        />
        {isHr ? (
          <Pressable
            onPress={() => router.push('/modules/employee-create')}
            style={styles.addBtn}
          >
            <Text style={styles.addBtnText}>+ Register New Employee</Text>
          </Pressable>
        ) : null}
      </View>

      <FlashList
        data={data}
        keyboardDismissMode="on-drag"
        refreshing={isRefetching}
        onRefresh={() => void refetch()}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <LedgerCard>
            <Text style={Typography.body}>No matching employees in your scope.</Text>
          </LedgerCard>
        }
        renderItem={({ item }) => (
          <Pressable onPress={() => router.push(`/modules/employee/${item.id}`)}>
            <LedgerCard style={styles.card}>
              <View style={styles.row}>
                <View style={{ flex: 1 }}>
                  <Text style={Typography.h3}>
                    {item.firstName} {item.lastName}
                  </Text>
                  <Text style={[Typography.caption, Typography.tabular]}>
                    {item.employeeCode} · {item.workerCategory}
                  </Text>
                </View>
                <StatusBadge label={item.employmentStatus} tone="present" />
              </View>
            </LedgerCard>
          </Pressable>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.canvas },
  searchWrap: { padding: Spacing.lg, paddingBottom: Spacing.sm },
  searchInput: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.control,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    fontSize: 14,
    color: Colors.inkPrimary,
  },
  list: { padding: Spacing.lg, paddingTop: Spacing.sm, paddingBottom: Spacing.xxl },
  card: { marginBottom: Spacing.sm },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  addBtn: {
    marginTop: Spacing.sm,
    backgroundColor: Colors.brandPrimary,
    borderRadius: Radii.control,
    paddingVertical: 10,
    alignItems: 'center',
  },
  addBtnText: { color: Colors.inkInverse, fontWeight: '700', fontSize: 13 },
});
