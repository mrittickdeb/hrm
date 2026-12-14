import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Award } from 'lucide-react-native';
import { Role } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { StatusBadge } from '../../src/components/StatusBadge';
import { ActionFeedbackModal, useActionFeedback } from '../../src/components/ActionConfirmModal';
import { apiRequest } from '../../src/services/apiClient';
import { useAuthStore } from '../../src/stores/authStore';

interface KpiVm {
  id: string;
  employeeId: string;
  title: string;
  weightPercent: number;
  targetValue: number;
  achievedValue: number | null;
  selfScore: number | null;
  managerScore: number | null;
}

interface EvaluationVm {
  id: string;
  employeeId: string;
  cycleYear: number;
  cycleMonth: number;
  overallRating: number;
  feedback: string;
  status: string;
}

interface RecognitionVm {
  id: string;
  badgeTitle: string;
  note: string;
  month: number;
  year: number;
}

interface EmployeeLite {
  id: string;
  firstName: string;
  employeeCode: string;
}

export default function PerformanceScreen() {
  const user = useAuthStore((s) => s.user);
  const viewingAsRole = useAuthStore((s) => s.viewingAsRole) ?? user?.role ?? Role.EMPLOYEE;
  const isManagerOrHr = viewingAsRole !== Role.EMPLOYEE;

  const now = new Date();
  const [evalEmpId, setEvalEmpId] = useState('');
  const [rating, setRating] = useState('4.5');
  const [feedback, setFeedback] = useState('');
  const [badgeTitle, setBadgeTitle] = useState('Zero-Late Champion');
  const [selfInputs, setSelfInputs] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [isErr, setIsErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const { confirmAction, showError, modalProps } = useActionFeedback();

  const { data: kpis = [], refetch: refetchKpis } = useQuery({
    queryKey: ['perf-kpis'],
    queryFn: () => apiRequest<KpiVm[]>('/performance/kpis'),
  });

  const { data: evals = [], refetch: refetchEvals } = useQuery({
    queryKey: ['perf-evals'],
    queryFn: () => apiRequest<EvaluationVm[]>('/performance/evaluations'),
  });

  const { data: recognitions = [], refetch: refetchRec } = useQuery({
    queryKey: ['perf-recognitions'],
    queryFn: () => apiRequest<RecognitionVm[]>('/performance/recognitions'),
  });

  const { data: team = [] } = useQuery({
    queryKey: ['perf-team'],
    enabled: isManagerOrHr,
    queryFn: () => apiRequest<EmployeeLite[]>('/employees'),
  });

  const selectedEmp = evalEmpId || team.find((e) => e.id !== user?.employeeId)?.id || '';

  const saveSelfUpdate = (kpi: KpiVm) => {
    const val = Number(selfInputs[kpi.id] ?? kpi.targetValue);
    confirmAction({
      title: 'Update KPI Progress?',
      message: `Save achieved value (${val}) for "${kpi.title}"?`,
      confirmLabel: 'Yes, Update',
      cancelLabel: 'No',
      successTitle: 'KPI Updated',
      onConfirm: async () => {
        await apiRequest(`/performance/kpis/${kpi.id}/self-update`, {
          method: 'PATCH',
          body: { achievedValue: val, selfScore: 4.5 },
        });
        await refetchKpis();
        return `Saved progress for "${kpi.title}".`;
      },
    });
  };

  const submitEvaluation = () => {
    if (!selectedEmp || feedback.trim().length < 5) {
      showError('Missing Details', 'Select an employee and enter feedback (min 5 characters).');
      return;
    }
    const clampedRating = Math.min(5, Math.max(1, Number(rating) || 4));
    confirmAction({
      title: 'Submit Monthly Rating?',
      message: `Submit ${clampedRating.toFixed(1)}/5 evaluation rating?`,
      confirmLabel: 'Yes, Submit',
      cancelLabel: 'No',
      successTitle: 'Evaluation Submitted',
      onConfirm: async () => {
        await apiRequest('/performance/evaluations', {
          method: 'POST',
          body: {
            employeeId: selectedEmp,
            cycleYear: now.getUTCFullYear(),
            cycleMonth: now.getUTCMonth() + 1,
            overallRating: clampedRating,
            feedback: feedback.trim(),
          },
        });
        setFeedback('');
        await refetchEvals();
        return 'Monthly performance evaluation submitted.';
      },
    });
  };

  const awardRecognition = () => {
    if (!selectedEmp || badgeTitle.trim().length < 3) {
      showError('Missing Details', 'Select an employee and badge title.');
      return;
    }
    confirmAction({
      title: 'Award Recognition Badge?',
      message: `Award "${badgeTitle.trim()}" to the selected employee?`,
      confirmLabel: 'Yes, Award',
      cancelLabel: 'No',
      successTitle: 'Badge Awarded',
      onConfirm: async () => {
        await apiRequest('/performance/recognitions', {
          method: 'POST',
          body: {
            employeeId: selectedEmp,
            badgeTitle: badgeTitle.trim(),
            note: feedback.trim() || 'Recognized for consistent excellence.',
            month: now.getUTCMonth() + 1,
            year: now.getUTCFullYear(),
          },
        });
        await refetchRec();
        return 'Recognition badge awarded successfully!';
      },
    });
  };

  const acknowledge = (id: string) => {
    confirmAction({
      title: 'Acknowledge Review?',
      message: 'Confirm that you have read your performance evaluation?',
      confirmLabel: 'Yes, Acknowledge',
      cancelLabel: 'No',
      successTitle: 'Acknowledged',
      onConfirm: async () => {
        await apiRequest(`/performance/evaluations/${id}/acknowledge`, { method: 'POST' });
        await refetchEvals();
        return 'Performance review acknowledged.';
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
      {msg ? (
        <LedgerCard style={{ backgroundColor: isErr ? Colors.absentBg : Colors.presentBg }}>
          <Text
            style={[
              Typography.caption,
              { color: isErr ? Colors.absentInk : Colors.presentInk, fontWeight: '600' },
            ]}
          >
            {msg}
          </Text>
        </LedgerCard>
      ) : null}

      {isManagerOrHr && team.length > 0 ? (
        <LedgerCard style={styles.card}>
          <Text style={Typography.h2}>Evaluate & Recognize Team</Text>
          <View style={styles.chipRow}>
            {team
              .filter((e) => e.id !== user?.employeeId)
              .slice(0, 6)
              .map((emp) => (
                <Pressable
                  key={emp.id}
                  onPress={() => setEvalEmpId(emp.id)}
                  style={[styles.chip, selectedEmp === emp.id && styles.chipActive]}
                >
                  <Text style={[styles.chipText, selectedEmp === emp.id && styles.chipTextActive]}>
                    {emp.firstName} ({emp.employeeCode.slice(-4)})
                  </Text>
                </Pressable>
              ))}
          </View>
          <TextInput
            value={rating}
            onChangeText={setRating}
            placeholder="Rating 1.0 - 5.0"
            keyboardType="decimal-pad"
            style={[styles.input, Typography.tabular]}
          />
          <TextInput
            value={feedback}
            onChangeText={setFeedback}
            placeholder="Manager evaluation feedback..."
            style={styles.input}
          />
          <View style={styles.row}>
            <Pressable onPress={submitEvaluation} style={[styles.ackBtn, { flex: 1 }]}>
              <Text style={styles.ackText}>Submit Rating</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setBadgeTitle('Star Performer');
                awardRecognition();
              }}
              style={[styles.secBtn, { flex: 1 }]}
            >
              <Text style={styles.secText}>Award Badge</Text>
            </Pressable>
          </View>
        </LedgerCard>
      ) : null}

      <Text style={Typography.micro}>MONTHLY KPI SCORECARD</Text>
      {kpis.length === 0 ? (
        <LedgerCard>
          <Text style={Typography.body}>No KPIs assigned for the current cycle.</Text>
        </LedgerCard>
      ) : (
        kpis.map((k) => (
          <LedgerCard key={k.id} style={styles.card}>
            <View style={styles.row}>
              <Text style={Typography.h3}>{k.title}</Text>
              <StatusBadge label={`${k.weightPercent}% WT`} tone="neutral" />
            </View>
            <Text style={[Typography.caption, Typography.tabular]}>
              Target: {k.targetValue} · Achieved: {k.achievedValue ?? '—'} · Rating:{' '}
              {k.managerScore ?? k.selfScore ?? '—'}/5
            </Text>
            {k.employeeId === user?.employeeId ? (
              <View style={styles.row}>
                <TextInput
                  value={selfInputs[k.id] ?? String(k.achievedValue ?? k.targetValue)}
                  onChangeText={(v) => setSelfInputs((prev) => ({ ...prev, [k.id]: v }))}
                  keyboardType="numeric"
                  style={[styles.input, { flex: 1 }]}
                />
                <Pressable
                  onPress={() => saveSelfUpdate(k)}
                  style={[styles.ackBtn, { paddingHorizontal: 14, marginTop: 0 }]}
                >
                  <Text style={styles.ackText}>Update</Text>
                </Pressable>
              </View>
            ) : null}
          </LedgerCard>
        ))
      )}

      <Text style={[Typography.micro, { marginTop: Spacing.sm }]}>EVALUATIONS & RATINGS</Text>
      {evals.map((ev) => (
        <LedgerCard key={ev.id} style={styles.card}>
          <View style={styles.row}>
            <Text style={[Typography.h2, Typography.tabular]}>
              {ev.cycleMonth}/{ev.cycleYear} · ★ {ev.overallRating.toFixed(1)}
            </Text>
            <StatusBadge
              label={ev.status}
              tone={ev.status === 'ACKNOWLEDGED' ? 'present' : 'late'}
            />
          </View>
          <Text style={Typography.body}>{ev.feedback}</Text>
          {ev.status === 'SUBMITTED' && ev.employeeId === user?.employeeId ? (
            <Pressable onPress={() => acknowledge(ev.id)} style={styles.ackBtn}>
              <Text style={styles.ackText}>Acknowledge Review</Text>
            </Pressable>
          ) : null}
        </LedgerCard>
      ))}

      <Text style={[Typography.micro, { marginTop: Spacing.sm }]}>RECOGNITION WALL</Text>
      {recognitions.map((r) => (
        <LedgerCard key={r.id} style={styles.card}>
          <View style={styles.badgeRow}>
            <Award size={16} color={Colors.brandAccent} />
            <Text style={Typography.h3}>{r.badgeTitle}</Text>
          </View>
          <Text style={Typography.caption}>{r.note}</Text>
        </LedgerCard>
      ))}
    </ScrollView>
    <ActionFeedbackModal {...modalProps} />
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.canvas },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl, gap: Spacing.sm },
  card: { gap: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  input: {
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: Radii.control,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    fontSize: 13,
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
  ackBtn: {
    marginTop: 4,
    backgroundColor: Colors.brandPrimary,
    borderRadius: Radii.control,
    paddingVertical: 10,
    alignItems: 'center',
  },
  ackText: { color: Colors.inkInverse, fontWeight: '700', fontSize: 13 },
  secBtn: {
    marginTop: 4,
    backgroundColor: Colors.surfaceSubtle,
    borderRadius: Radii.control,
    paddingVertical: 10,
    alignItems: 'center',
  },
  secText: { color: Colors.inkPrimary, fontWeight: '700', fontSize: 13 },
});
