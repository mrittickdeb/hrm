import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { CandidateStage, rupeesToPaise } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { StatusBadge } from '../../src/components/StatusBadge';
import { ActionFeedbackModal, useActionFeedback } from '../../src/components/ActionConfirmModal';
import { apiRequest } from '../../src/services/apiClient';

interface JobVm {
  id: string;
  title: string;
  openingsCount: number;
  status: string;
}

interface OrgMeta {
  departments: Array<{ id: string; code: string; name: string }>;
  designations: Array<{ id: string; title: string; level: number }>;
  locations: Array<{ id: string; code: string; name: string; stateCode: string }>;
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
  const [isErr, setIsErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const [jobTitle, setJobTitle] = useState('');
  const [openingsCount, setOpeningsCount] = useState('1');
  const [jobDesc, setJobDesc] = useState('');
  const [deptId, setDeptId] = useState('');
  const [desigId, setDesigId] = useState('');
  const [locId, setLocId] = useState('');
  const { confirmAction, showError, modalProps } = useActionFeedback();

  const { data: meta } = useQuery({
    queryKey: ['org-metadata'],
    queryFn: () => apiRequest<OrgMeta>('/org/metadata'),
  });

  const { data: jobs = [], refetch: refetchJobs } = useQuery({
    queryKey: ['recruitment-jobs'],
    queryFn: () => apiRequest<JobVm[]>('/recruitment/jobs'),
  });

  const { data: candidates = [], refetch } = useQuery({
    queryKey: ['recruitment-candidates'],
    queryFn: () => apiRequest<CandidateVm[]>('/recruitment/candidates'),
  });

  const selectedDept = deptId || meta?.departments[0]?.id || '';
  const selectedDesig = desigId || meta?.designations[0]?.id || '';
  const selectedLoc = locId || meta?.locations[0]?.id || '';

  const createJob = () => {
    if (jobTitle.trim().length < 3 || jobDesc.trim().length < 10) {
      showError(
        'Missing Job Details',
        'Enter a job title (min 3 chars) and description (min 10 chars).',
      );
      return;
    }
    const openings = Math.max(1, parseInt(openingsCount, 10) || 1);
    confirmAction({
      title: 'Publish Job Opening?',
      message: `Create "${jobTitle.trim()}" (${openings} opening${openings > 1 ? 's' : ''})?`,
      confirmLabel: 'Yes, Publish',
      cancelLabel: 'No',
      successTitle: 'Job Requisition Created',
      onConfirm: async () => {
        await apiRequest('/recruitment/jobs', {
          method: 'POST',
          body: {
            title: jobTitle.trim(),
            departmentId: selectedDept,
            designationId: selectedDesig,
            locationId: selectedLoc,
            openingsCount: openings,
            description: jobDesc.trim(),
          },
        });
        setJobTitle('');
        setJobDesc('');
        setOpeningsCount('1');
        await refetchJobs();
        return `Published "${jobTitle.trim()}" requisition.`;
      },
    });
  };

  const moveCandidateStage = (cand: CandidateVm, nextStage: CandidateStage) => {
    confirmAction({
      title: `Move ${cand.fullName} to ${nextStage}?`,
      message: `Update candidate stage from ${cand.stage} to ${nextStage}?`,
      confirmLabel: `Yes, Set ${nextStage}`,
      cancelLabel: 'No',
      destructive: nextStage === CandidateStage.REJECTED,
      successTitle: 'Candidate Updated',
      onConfirm: async () => {
        await apiRequest(`/recruitment/candidates/${cand.id}/stage`, {
          method: 'PATCH',
          body: { stage: nextStage },
        });
        await refetch();
        return `${cand.fullName} moved to ${nextStage}.`;
      },
    });
  };

  const onboardCandidate = (cand: CandidateVm) => {
    confirmAction({
      title: `Onboard ${cand.fullName}?`,
      message: `Create employee profile & salary structure for ${cand.fullName}?`,
      confirmLabel: 'Yes, Onboard',
      cancelLabel: 'No',
      successTitle: 'Candidate Onboarded',
      onConfirm: async () => {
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
        await refetch();
        return `Onboarded ${cand.fullName} as ${res.employeeCode}.`;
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
        <Text style={Typography.h2}>Create Job Opening</Text>
        <TextInput
          value={jobTitle}
          onChangeText={setJobTitle}
          placeholder="Job Title (e.g. Packaging Supervisor)"
          placeholderTextColor={Colors.inkMuted}
          style={styles.input}
        />
        <TextInput
          value={openingsCount}
          onChangeText={setOpeningsCount}
          placeholder="Openings (e.g. 2)"
          keyboardType="numeric"
          placeholderTextColor={Colors.inkMuted}
          style={styles.input}
        />
        <Text style={Typography.micro}>DEPARTMENT · LOCATION</Text>
        <View style={styles.chipRow}>
          {(meta?.departments ?? []).map((d) => (
            <Pressable
              key={d.id}
              onPress={() => setDeptId(d.id)}
              style={[styles.chip, selectedDept === d.id && styles.chipActive]}
            >
              <Text style={[styles.chipText, selectedDept === d.id && styles.chipTextActive]}>
                {d.code}
              </Text>
            </Pressable>
          ))}
          {(meta?.locations ?? []).map((l) => (
            <Pressable
              key={l.id}
              onPress={() => setLocId(l.id)}
              style={[styles.chip, selectedLoc === l.id && styles.chipActive]}
            >
              <Text style={[styles.chipText, selectedLoc === l.id && styles.chipTextActive]}>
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
              onPress={() => setDesigId(g.id)}
              style={[styles.chip, selectedDesig === g.id && styles.chipActive]}
            >
              <Text style={[styles.chipText, selectedDesig === g.id && styles.chipTextActive]}>
                {g.title}
              </Text>
            </Pressable>
          ))}
        </View>
        <TextInput
          value={jobDesc}
          onChangeText={setJobDesc}
          placeholder="Role description & shift requirements (min 10 chars)..."
          placeholderTextColor={Colors.inkMuted}
          multiline
          style={styles.input}
        />
        <Pressable onPress={createJob} style={styles.onboardBtn}>
          <Text style={styles.onboardText}>Publish Job Opening</Text>
        </Pressable>
      </LedgerCard>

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
        <LedgerCard style={{ backgroundColor: isErr ? Colors.absentBg : Colors.presentBg }}>
          <Text
            style={[
              Typography.body,
              { color: isErr ? Colors.absentInk : Colors.presentInk, fontWeight: '600' },
            ]}
          >
            {statusMsg}
          </Text>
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

          {!c.onboardedEmployeeId &&
          c.stage !== CandidateStage.HIRED &&
          c.stage !== CandidateStage.REJECTED ? (
            <View style={styles.chipRow}>
              {c.stage !== CandidateStage.SHORTLISTED ? (
                <Pressable
                  onPress={() => moveCandidateStage(c, CandidateStage.SHORTLISTED)}
                  style={styles.stageBtn}
                >
                  <Text style={styles.stageText}>Shortlist</Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => moveCandidateStage(c, CandidateStage.HIRED)}
                style={[styles.stageBtn, { borderColor: Colors.presentInk, backgroundColor: Colors.presentBg }]}
              >
                <Text style={[styles.stageText, { color: Colors.presentInk }]}>Mark Hired</Text>
              </Pressable>
              <Pressable
                onPress={() => moveCandidateStage(c, CandidateStage.REJECTED)}
                style={[styles.stageBtn, { borderColor: Colors.absentInk, backgroundColor: Colors.absentBg }]}
              >
                <Text style={[styles.stageText, { color: Colors.absentInk }]}>Reject</Text>
              </Pressable>
            </View>
          ) : null}

          {c.stage === CandidateStage.HIRED && !c.onboardedEmployeeId ? (
            <Pressable
              disabled={busy}
              onPress={() => onboardCandidate(c)}
              style={[styles.onboardBtn, busy && { opacity: 0.6 }]}
            >
              <Text style={styles.onboardText}>
                {busy ? 'Onboarding...' : 'Convert to Employee (1-Click Onboard)'}
              </Text>
            </Pressable>
          ) : null}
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
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.sm },
  onboardBtn: {
    marginTop: 4,
    backgroundColor: Colors.brandPrimary,
    borderRadius: Radii.control,
    paddingVertical: 10,
    alignItems: 'center',
  },
  onboardText: { color: Colors.inkInverse, fontWeight: '700', fontSize: 13 },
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
  stageBtn: {
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: Radii.badge,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  stageText: { fontSize: 12, fontWeight: '700', color: Colors.inkPrimary },
});
