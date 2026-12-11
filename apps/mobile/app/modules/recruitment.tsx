import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { CandidateStage, rupeesToPaise } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { StatusBadge } from '../../src/components/StatusBadge';
import { apiRequest } from '../../src/services/apiClient';

interface JobVm {
  id: string;
  title: string;
  openingsCount: number;
  status: string;
}

interface CandidateVm {
  id: string;
  jobPostingId: string;
  fullName: string;
  phone: string;
  stage: CandidateStage;
  experienceYears: number | null;
  evaluationScore: number | null;
  onboardedEmployeeId: string | null;
}

export default function RecruitmentScreen() {
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const { data: jobs = [] } = useQuery({
    queryKey: ['recruitment-jobs'],
    queryFn: () => apiRequest<JobVm[]>('/recruitment/jobs'),
  });

  const { data: candidates = [], refetch } = useQuery({
    queryKey: ['recruitment-candidates'],
    queryFn: () => apiRequest<CandidateVm[]>('/recruitment/candidates'),
  });

  const onboardCandidate = async (cand: CandidateVm) => {
    setStatusMsg(null);
    const res = await apiRequest<{ employeeCode: string }>(
      `/recruitment/candidates/${cand.id}/onboard`,
      {
        method: 'POST',
        body: {
          joiningDate: new Date().toISOString().slice(0, 10),
          monthlyCtcPaise: rupeesToPaise(18_500),
          basicPaise: rupeesToPaise(10_000),
          hraPaise: rupeesToPaise(5_000),
          conveyancePaise: rupeesToPaise(1_600),
          specialAllowancePaise: rupeesToPaise(1_900),
        },
      },
    );
    setStatusMsg(`Onboarded ${cand.fullName} as ${res.employeeCode}`);
    await refetch();
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={Typography.micro}>OPEN REQUISITIONS</Text>
      {jobs.length === 0 ? (
        <LedgerCard>
          <Text style={Typography.body}>No open job postings.</Text>
        </LedgerCard>
      ) : (
        jobs.map((j) => (
          <LedgerCard key={j.id} style={styles.card}>
            <View style={styles.row}>
              <Text style={Typography.h3}>{j.title}</Text>
              <StatusBadge label={`${j.openingsCount} OPEN`} tone="present" />
            </View>
            <Text style={Typography.caption}>Status: {j.status}</Text>
          </LedgerCard>
        ))
      )}

      {statusMsg ? (
        <LedgerCard style={{ backgroundColor: Colors.presentBg }}>
          <Text style={[Typography.body, { color: Colors.presentInk }]}>{statusMsg}</Text>
        </LedgerCard>
      ) : null}

      <Text style={[Typography.micro, { marginTop: Spacing.sm }]}>CANDIDATE PIPELINE</Text>
      {candidates.map((c) => (
        <LedgerCard key={c.id} style={styles.card}>
          <View style={styles.row}>
            <View>
              <Text style={Typography.h3}>{c.fullName}</Text>
              <Text style={[Typography.caption, Typography.tabular]}>
                {c.phone}
                {c.experienceYears !== null ? ` · ${c.experienceYears}y exp` : ''}
              </Text>
            </View>
            <StatusBadge
              label={c.onboardedEmployeeId ? 'ONBOARDED' : c.stage}
              tone={
                c.onboardedEmployeeId || c.stage === CandidateStage.HIRED
                  ? 'present'
                  : c.stage === CandidateStage.REJECTED
                    ? 'absent'
                    : 'leave'
              }
            />
          </View>

          {c.stage === CandidateStage.HIRED && !c.onboardedEmployeeId ? (
            <Pressable onPress={() => void onboardCandidate(c)} style={styles.onboardBtn}>
              <Text style={styles.onboardText}>Convert to Employee (1-Click Onboard)</Text>
            </Pressable>
          ) : null}
        </LedgerCard>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.canvas },
  content: { padding: Spacing.lg, gap: Spacing.sm },
  card: { gap: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  onboardBtn: {
    marginTop: 4,
    backgroundColor: Colors.brandPrimary,
    borderRadius: Radii.control,
    paddingVertical: 10,
    alignItems: 'center',
  },
  onboardText: { color: Colors.inkInverse, fontWeight: '700', fontSize: 13 },
});
