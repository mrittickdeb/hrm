import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { EssRequestCategory, EssRequestStatus, Role } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { StatusBadge } from '../../src/components/StatusBadge';
import { ActionFeedbackModal, useActionFeedback } from '../../src/components/ActionConfirmModal';
import { apiRequest } from '../../src/services/apiClient';
import { useAuthStore } from '../../src/stores/authStore';

interface EssVm {
  id: string;
  employeeId: string;
  employeeName?: string;
  employeeCode?: string;
  category: string;
  subject: string;
  status: string;
  resolutionNote: string | null;
  createdAt: string;
}

export default function EssHelpdeskScreen() {
  const user = useAuthStore((s) => s.user);
  const activeRole = useAuthStore((s) => s.viewingAsRole) ?? user?.role ?? Role.EMPLOYEE;
  const isHr = activeRole === Role.HR_ADMIN || activeRole === Role.SUPER_ADMIN;

  const [category, setCategory] = useState<EssRequestCategory>(EssRequestCategory.SALARY_CERT);
  const [subject, setSubject] = useState('');
  const [noteMap, setNoteMap] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [isErr, setIsErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const { confirmAction, showError, modalProps } = useActionFeedback();

  const { data: requests = [], refetch } = useQuery({
    queryKey: ['ess-requests'],
    queryFn: () => apiRequest<EssVm[]>('/ess/requests'),
  });

  const resolveRequest = (r: EssVm, nextStatus: 'RESOLVED' | 'REJECTED') => {
    const note = (noteMap[r.id] ?? '').trim();
    if (note.length < 3) {
      showError('Note Required', 'Enter an HR resolution note (at least 3 characters).');
      return;
    }
    const label = nextStatus === 'RESOLVED' ? 'Resolve' : 'Reject';
    confirmAction({
      title: `${label} HR Request?`,
      message: `${label} "${r.subject}" for ${r.employeeName ?? 'this employee'}?`,
      confirmLabel: `Yes, ${label}`,
      cancelLabel: 'No',
      destructive: nextStatus === 'REJECTED',
      successTitle: nextStatus === 'RESOLVED' ? 'Request Resolved' : 'Request Rejected',
      onConfirm: async () => {
        await apiRequest(`/ess/requests/${r.id}/resolve`, {
          method: 'PATCH',
          body: { status: nextStatus, resolutionNote: note },
        });
        setNoteMap((prev) => {
          const copy = { ...prev };
          delete copy[r.id];
          return copy;
        });
        await refetch();
        return `HR request marked ${nextStatus}.`;
      },
    });
  };

  const submitRequest = () => {
    setIsErr(false);
    setMsg(null);
    if (subject.trim().length < 4) {
      showError('Details Required', 'Enter at least 4 characters describing your HR request.');
      return;
    }
    confirmAction({
      title: 'Submit HR Request?',
      message: `Send "${category.replace('_', ' ')}" request to HR?`,
      confirmLabel: 'Yes, Submit',
      cancelLabel: 'No',
      successTitle: 'HR Request Submitted',
      onConfirm: async () => {
        await apiRequest('/ess/requests', {
          method: 'POST',
          body: { category, subject: subject.trim() },
        });
        setSubject('');
        await refetch();
        return 'Your request has been sent to HR.';
      },
    });
  };

  return (
    <>
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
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
        {msg ? (
          <Text style={[Typography.caption, { color: isErr ? Colors.absentInk : Colors.presentInk, fontWeight: '600' }]}>
            {msg}
          </Text>
        ) : null}
        <Pressable
          disabled={busy}
          onPress={submitRequest}
          style={[styles.submitBtn, busy && { opacity: 0.6 }]}
        >
          <Text style={styles.submitText}>{busy ? 'Submitting...' : 'Submit HR Request'}</Text>
        </Pressable>
      </LedgerCard>

      <Text style={Typography.micro}>{isHr ? 'ALL EMPLOYEE HR REQUESTS' : 'MY HR REQUESTS'}</Text>
      {requests.map((r) => {
        const canResolve =
          isHr &&
          r.employeeId !== user?.employeeId &&
          (r.status === EssRequestStatus.OPEN || r.status === EssRequestStatus.IN_PROGRESS);
        return (
          <LedgerCard key={r.id} style={styles.card}>
            <View style={styles.row}>
              <Text style={Typography.micro}>
                {r.category}
                {isHr && r.employeeName
                  ? ` · ${r.employeeName}${r.employeeCode ? ` (${r.employeeCode})` : ''}`
                  : ''}
              </Text>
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
            {canResolve ? (
              <View style={{ gap: 8, marginTop: 4 }}>
                <TextInput
                  value={noteMap[r.id] ?? ''}
                  onChangeText={(txt) => setNoteMap((prev) => ({ ...prev, [r.id]: txt }))}
                  placeholder="Enter HR resolution / rejection note (min 3 chars)..."
                  placeholderTextColor={Colors.inkMuted}
                  style={styles.input}
                />
                <View style={styles.row}>
                  <Pressable
                    onPress={() => resolveRequest(r, 'REJECTED')}
                    style={[styles.actionBtn, styles.rejectBtn]}
                  >
                    <Text style={styles.rejectText}>Reject</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => resolveRequest(r, 'RESOLVED')}
                    style={[styles.actionBtn, styles.resolveBtn]}
                  >
                    <Text style={styles.submitText}>Resolve</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
          </LedgerCard>
        );
      })}
    </ScrollView>
    <ActionFeedbackModal {...modalProps} />
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.canvas },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl, gap: Spacing.md },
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
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.sm },
  actionBtn: { flex: 1, borderRadius: Radii.control, paddingVertical: 10, alignItems: 'center' },
  resolveBtn: { backgroundColor: Colors.presentInk },
  rejectBtn: { backgroundColor: Colors.absentBg, borderWidth: 1, borderColor: Colors.absentInk },
  rejectText: { color: Colors.absentInk, fontWeight: '700', fontSize: 13 },
});
