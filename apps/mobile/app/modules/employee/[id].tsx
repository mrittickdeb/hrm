import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Role, formatInr, rupeesToPaise } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../../../src/theme/tokens';
import { LedgerCard } from '../../../src/components/LedgerCard';
import { StatusBadge } from '../../../src/components/StatusBadge';
import { ActionFeedbackModal, useActionFeedback } from '../../../src/components/ActionConfirmModal';
import { apiRequest } from '../../../src/services/apiClient';
import { useAuthStore } from '../../../src/stores/authStore';
import { pickAndUploadEmployeeDocument } from '../../../src/utils/fileActions';

interface EmployeeDetailVm {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string | null;
  role?: Role;
  workerCategory: string;
  employmentStatus: string;
  joiningDate: string;
  panNumber: string | null;
  uanNumber: string | null;
  esicNumber: string | null;
  bankAccountNumber: string | null;
  bankIfsc: string | null;
  biometricUserId: string | null;
  allowMobilePunch?: boolean;
}

interface DocVm {
  id: string;
  docType: string;
  fileName: string;
  isVerified: boolean;
}

interface SalStructVm {
  id: string;
  effectiveFrom: string;
  monthlyCtcPaise: number;
  basicPaise: number;
  hraPaise: number;
}

export default function EmployeeProfileScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const user = useAuthStore((s) => s.user);
  const viewingAsRole = useAuthStore((s) => s.viewingAsRole) ?? user?.role ?? Role.EMPLOYEE;
  const isHr = viewingAsRole === Role.HR_ADMIN || viewingAsRole === Role.SUPER_ADMIN;
  const [docType, setDocType] = useState<
    'PAN' | 'AADHAAR' | 'OFFER_LETTER' | 'BANK_PASSBOOK'
  >('PAN');
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);
  const [newCtcRupees, setNewCtcRupees] = useState('');
  const { confirmAction, showError, modalProps } = useActionFeedback();

  const { data: emp, refetch: refetchEmp } = useQuery({
    queryKey: ['employee-detail', id],
    enabled: Boolean(id),
    queryFn: () => apiRequest<EmployeeDetailVm>(`/employees/${id}`),
  });

  const { data: docs = [], refetch: refetchDocs } = useQuery({
    queryKey: ['employee-docs', id],
    enabled: Boolean(id),
    queryFn: () => apiRequest<DocVm[]>(`/employees/${id}/documents`),
  });

  const { data: salaries = [], refetch: refetchSalaries } = useQuery({
    queryKey: ['employee-salaries', id],
    enabled: Boolean(id) && (isHr || user?.employeeId === id),
    queryFn: () => apiRequest<SalStructVm[]>(`/payroll/salary-structure/${id}`),
  });

  const canManageTarget =
    isHr && !(viewingAsRole === Role.HR_ADMIN && emp?.role === Role.SUPER_ADMIN);
  const canEditSalary =
    canManageTarget && !(viewingAsRole === Role.HR_ADMIN && id === user?.employeeId);

  const toggleMobilePunch = () => {
    if (!emp || !id) return;
    const nextVal = !(emp.allowMobilePunch ?? true);
    confirmAction({
      title: `${nextVal ? 'Enable' : 'Disable'} Mobile GPS Punch?`,
      message: `${nextVal ? 'Allow' : 'Disable'} mobile GPS check-in/out for ${emp.firstName}?`,
      confirmLabel: 'Yes, Update',
      cancelLabel: 'No',
      successTitle: 'Punch Access Updated',
      onConfirm: async () => {
        await apiRequest(`/employees/${id}`, {
          method: 'PATCH',
          body: { allowMobilePunch: nextVal },
        });
        await refetchEmp();
        return `Mobile GPS punch ${nextVal ? 'enabled' : 'disabled'} for ${emp.employeeCode}.`;
      },
    });
  };

  const updateSalary = () => {
    if (!emp || !id) return;
    const monthlyCtc = Number(newCtcRupees);
    if (!Number.isFinite(monthlyCtc) || monthlyCtc < 5000) {
      showError('Invalid CTC', 'Enter a valid monthly gross CTC in INR (at least 5000).');
      return;
    }
    confirmAction({
      title: 'Update Salary Structure?',
      message: `Set new monthly CTC of ₹${monthlyCtc} for ${emp.firstName} ${emp.lastName}?`,
      confirmLabel: 'Yes, Save Salary',
      cancelLabel: 'No',
      successTitle: 'Salary Updated',
      onConfirm: async () => {
        const ctcPaise = rupeesToPaise(monthlyCtc);
        const basicPaise = Math.round(ctcPaise * 0.5);
        const hraPaise = Math.round(ctcPaise * 0.25);
        const conveyancePaise = rupeesToPaise(1600);
        const specialAllowancePaise = Math.max(0, ctcPaise - basicPaise - hraPaise - conveyancePaise);
        await apiRequest('/payroll/salary-structure', {
          method: 'POST',
          body: {
            employeeId: id,
            effectiveFrom: new Date().toISOString().slice(0, 10),
            monthlyCtcPaise: ctcPaise,
            basicPaise,
            hraPaise,
            conveyancePaise,
            specialAllowancePaise,
          },
        });
        setNewCtcRupees('');
        await refetchSalaries();
        return `Updated monthly CTC for ${emp.employeeCode} to ₹${monthlyCtc}.`;
      },
    });
  };

  const verifyDoc = (doc: DocVm) => {
    confirmAction({
      title: 'Verify KYC Document?',
      message: `Mark ${doc.docType} (${doc.fileName}) as verified?`,
      confirmLabel: 'Yes, Verify',
      cancelLabel: 'No',
      successTitle: 'Document Verified',
      onConfirm: async () => {
        await apiRequest(`/employees/${id}/documents/${doc.id}/verify`, { method: 'PATCH' });
        await refetchDocs();
        return `${doc.docType} verified successfully.`;
      },
    });
  };

  const handleUploadDoc = async () => {
    if (!id) return;
    setUploadMsg(null);
    try {
      const res = await pickAndUploadEmployeeDocument({ employeeId: id, docType });
      if (res.uploaded) {
        setUploadMsg(`Uploaded ${res.fileName}`);
        await refetchDocs();
      }
    } catch (err: any) {
      setUploadMsg(err?.message ?? 'Document upload failed');
    }
  };

  if (!emp) {
    return (
      <View style={styles.screen}>
        <LedgerCard style={{ margin: Spacing.lg }}>
          <Text style={Typography.body}>Loading employee profile...</Text>
        </LedgerCard>
      </View>
    );
  }

  return (
    <>
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <LedgerCard style={styles.card}>
        <View style={styles.row}>
          <View>
            <Text style={Typography.h1}>
              {emp.firstName} {emp.lastName}
            </Text>
            <Text style={[Typography.caption, Typography.tabular]}>
              {emp.employeeCode} · Joined {emp.joiningDate}
            </Text>
          </View>
          <StatusBadge label={emp.employmentStatus} tone="present" />
        </View>
        <Text style={Typography.body}>Phone: {emp.phone}</Text>
        {emp.email ? <Text style={Typography.body}>Email: {emp.email}</Text> : null}
        <Text style={Typography.caption}>
          Category: {emp.workerCategory} · Biometric ID: {emp.biometricUserId ?? 'Unmapped'}
        </Text>
      </LedgerCard>

      <LedgerCard style={styles.card}>
        <Text style={Typography.micro}>STATUTORY & BANK DETAILS</Text>
        <Text style={[Typography.body, Typography.tabular]}>
          PAN: {emp.panNumber ?? '—'} · UAN: {emp.uanNumber ?? '—'}
        </Text>
        <Text style={[Typography.body, Typography.tabular]}>
          Bank: {emp.bankAccountNumber ?? '—'} ({emp.bankIfsc ?? '—'})
        </Text>
      </LedgerCard>

      {salaries.length > 0 ? (
        <LedgerCard style={styles.card}>
          <Text style={Typography.micro}>CURRENT SALARY STRUCTURE</Text>
          <Text style={[Typography.h2, Typography.tabular, { color: Colors.brandPrimary }]}>
            {formatInr(salaries[0]!.monthlyCtcPaise)} / month
          </Text>
          <Text style={[Typography.caption, Typography.tabular]}>
            Basic: {formatInr(salaries[0]!.basicPaise)} · HRA: {formatInr(salaries[0]!.hraPaise)}
          </Text>
        </LedgerCard>
      ) : null}

      {canManageTarget ? (
        <LedgerCard style={styles.card}>
          <Text style={Typography.micro}>HR ACCESS CONTROLS</Text>
          <View style={styles.row}>
            <Text style={Typography.body}>
              Mobile GPS Punch: {emp.allowMobilePunch === false ? 'Disabled' : 'Enabled'}
            </Text>
            <Pressable onPress={toggleMobilePunch} style={styles.chip}>
              <Text style={styles.chipText}>
                {emp.allowMobilePunch === false ? 'Enable' : 'Disable'}
              </Text>
            </Pressable>
          </View>
          {canEditSalary ? (
            <View style={{ gap: 8, marginTop: 4 }}>
              <TextInput
                value={newCtcRupees}
                onChangeText={setNewCtcRupees}
                placeholder="New Monthly Gross CTC (INR)..."
                keyboardType="numeric"
                placeholderTextColor={Colors.inkMuted}
                style={styles.input}
              />
              <Pressable onPress={updateSalary} style={styles.verifyBtn}>
                <Text style={styles.verifyText}>Update Salary Structure</Text>
              </Pressable>
            </View>
          ) : null}
        </LedgerCard>
      ) : null}

      <Text style={Typography.micro}>DOCUMENT REPOSITORY</Text>
      {isHr ? (
        <LedgerCard style={styles.card}>
          <Text style={Typography.caption}>Upload KYC / HR Document</Text>
          <View style={styles.chipRow}>
            {(['PAN', 'AADHAAR', 'OFFER_LETTER', 'BANK_PASSBOOK'] as const).map((dt) => (
              <Pressable
                key={dt}
                onPress={() => setDocType(dt)}
                style={[styles.chip, docType === dt && styles.chipActive]}
              >
                <Text style={[styles.chipText, docType === dt && styles.chipTextActive]}>{dt}</Text>
              </Pressable>
            ))}
          </View>
          {uploadMsg ? <Text style={Typography.caption}>{uploadMsg}</Text> : null}
          <Pressable onPress={() => void handleUploadDoc()} style={styles.verifyBtn}>
            <Text style={styles.verifyText}>Pick & Upload {docType}</Text>
          </Pressable>
        </LedgerCard>
      ) : null}
      {docs.length === 0 ? (
        <LedgerCard>
          <Text style={Typography.body}>No documents uploaded yet.</Text>
        </LedgerCard>
      ) : (
        docs.map((d) => (
          <LedgerCard key={d.id} style={styles.card}>
            <View style={styles.row}>
              <View>
                <Text style={Typography.h3}>{d.docType}</Text>
                <Text style={Typography.caption}>{d.fileName}</Text>
              </View>
              <StatusBadge
                label={d.isVerified ? 'VERIFIED' : 'PENDING'}
                tone={d.isVerified ? 'present' : 'late'}
              />
            </View>
            {isHr && !d.isVerified ? (
              <Pressable onPress={() => verifyDoc(d)} style={styles.verifyBtn}>
                <Text style={styles.verifyText}>Verify KYC Document</Text>
              </Pressable>
            ) : null}
          </LedgerCard>
        ))
      )}
    </ScrollView>
    <ActionFeedbackModal {...modalProps} />
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.canvas },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl, gap: Spacing.md },
  card: { gap: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.sm },
  verifyBtn: {
    marginTop: 4,
    backgroundColor: Colors.brandPrimary,
    borderRadius: Radii.control,
    paddingVertical: 10,
    alignItems: 'center',
  },
  verifyText: { color: Colors.inkInverse, fontWeight: '700', fontSize: 13 },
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
    backgroundColor: Colors.surface,
  },
});
