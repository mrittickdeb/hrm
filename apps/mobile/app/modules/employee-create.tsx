import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { WorkerCategory, rupeesToPaise } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { apiRequest } from '../../src/services/apiClient';

interface OrgMeta {
  departments: Array<{ id: string; code: string; name: string }>;
  designations: Array<{ id: string; title: string; level: number }>;
  locations: Array<{ id: string; code: string; name: string; stateCode: string }>;
}

export default function EmployeeCreateScreen() {
  const { data: meta } = useQuery({
    queryKey: ['org-metadata'],
    queryFn: () => apiRequest<OrgMeta>('/org/metadata'),
  });

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('+91');
  const [departmentId, setDepartmentId] = useState('');
  const [designationId, setDesignationId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [category, setCategory] = useState<WorkerCategory>(WorkerCategory.FACTORY_SHIFT);
  const [ctcRupees, setCtcRupees] = useState('18500');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const deptId = departmentId || meta?.departments[0]?.id || '';
  const desigId = designationId || meta?.designations[0]?.id || '';
  const locId = locationId || meta?.locations[0]?.id || '';

  const handleSubmit = async () => {
    setStatusMsg(null);
    try {
      const emp = await apiRequest<{ id: string; employeeCode: string }>('/employees', {
        method: 'POST',
        body: {
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          phone: phone.trim(),
          departmentId: deptId,
          designationId: desigId,
          locationId: locId,
          workerCategory: category,
          joiningDate: new Date().toISOString().slice(0, 10),
        },
      });

      const monthlyCtc = Number(ctcRupees) || 18500;
      const ctcPaise = rupeesToPaise(monthlyCtc);
      const basicPaise = Math.round(ctcPaise * 0.5);
      const hraPaise = Math.round(ctcPaise * 0.25);
      const conveyancePaise = rupeesToPaise(1600);
      const specialAllowancePaise = Math.max(0, ctcPaise - basicPaise - hraPaise - conveyancePaise);

      await apiRequest('/payroll/salary-structure', {
        method: 'POST',
        body: {
          employeeId: emp.id,
          effectiveFrom: new Date().toISOString().slice(0, 10),
          monthlyCtcPaise: ctcPaise,
          basicPaise,
          hraPaise,
          conveyancePaise,
          specialAllowancePaise,
        },
      });

      setFirstName('');
      setLastName('');
      setStatusMsg(`Registered ${emp.employeeCode} with salary structure!`);
    } catch (err: any) {
      setStatusMsg(err?.message ?? 'Registration failed');
    }
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <LedgerCard style={styles.card}>
        <Text style={Typography.h2}>Register New Employee</Text>
        <TextInput
          value={firstName}
          onChangeText={setFirstName}
          placeholder="First Name"
          style={styles.input}
        />
        <TextInput
          value={lastName}
          onChangeText={setLastName}
          placeholder="Last Name"
          style={styles.input}
        />
        <TextInput
          value={phone}
          onChangeText={setPhone}
          placeholder="+9198XXXXXXXX"
          keyboardType="phone-pad"
          style={styles.input}
        />

        <Text style={Typography.micro}>DEPARTMENT</Text>
        <View style={styles.chipRow}>
          {(meta?.departments ?? []).map((d) => (
            <Pressable
              key={d.id}
              onPress={() => setDepartmentId(d.id)}
              style={[styles.chip, deptId === d.id && styles.chipActive]}
            >
              <Text style={[styles.chipText, deptId === d.id && styles.chipTextActive]}>
                {d.code}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text style={Typography.micro}>LOCATION</Text>
        <View style={styles.chipRow}>
          {(meta?.locations ?? []).map((l) => (
            <Pressable
              key={l.id}
              onPress={() => setLocationId(l.id)}
              style={[styles.chip, locId === l.id && styles.chipActive]}
            >
              <Text style={[styles.chipText, locId === l.id && styles.chipTextActive]}>
                {l.code}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text style={Typography.micro}>DESIGNATION</Text>
        <View style={styles.chipRow}>
          {(meta?.designations ?? []).map((g) => (
            <Pressable
              key={g.id}
              onPress={() => setDesignationId(g.id)}
              style={[styles.chip, desigId === g.id && styles.chipActive]}
            >
              <Text style={[styles.chipText, desigId === g.id && styles.chipTextActive]}>
                {g.title}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text style={Typography.micro}>WORKFORCE CATEGORY</Text>
        <View style={styles.chipRow}>
          {[WorkerCategory.FACTORY_SHIFT, WorkerCategory.OFFICE_FIXED, WorkerCategory.FIELD_SALES].map(
            (c) => (
              <Pressable
                key={c}
                onPress={() => setCategory(c)}
                style={[styles.chip, category === c && styles.chipActive]}
              >
                <Text style={[styles.chipText, category === c && styles.chipTextActive]}>{c}</Text>
              </Pressable>
            ),
          )}
        </View>

        <Text style={Typography.micro}>MONTHLY GROSS CTC (INR)</Text>
        <TextInput
          value={ctcRupees}
          onChangeText={setCtcRupees}
          keyboardType="numeric"
          style={[styles.input, Typography.tabular]}
        />

        {statusMsg ? <Text style={Typography.caption}>{statusMsg}</Text> : null}

        <Pressable onPress={() => void handleSubmit()} style={styles.submitBtn}>
          <Text style={styles.submitText}>Create Employee & Assign ID</Text>
        </Pressable>
      </LedgerCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.canvas },
  content: { padding: Spacing.lg },
  card: { gap: Spacing.sm },
  input: {
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: Radii.control,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    fontSize: 14,
    color: Colors.inkPrimary,
    backgroundColor: Colors.surface,
  },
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
  submitBtn: {
    marginTop: Spacing.sm,
    backgroundColor: Colors.brandPrimary,
    borderRadius: Radii.control,
    paddingVertical: 14,
    alignItems: 'center',
  },
  submitText: { color: Colors.inkInverse, fontWeight: '700', fontSize: 15 },
});
