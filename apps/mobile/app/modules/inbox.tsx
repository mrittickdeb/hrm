import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { AnnouncementCategory, Role } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../../src/theme/tokens';
import { LedgerCard } from '../../src/components/LedgerCard';
import { StatusBadge } from '../../src/components/StatusBadge';
import { ActionFeedbackModal, useActionFeedback } from '../../src/components/ActionConfirmModal';
import { apiRequest } from '../../src/services/apiClient';
import { useAuthStore } from '../../src/stores/authStore';

interface AnnouncementVm {
  id: string;
  title: string;
  body: string;
  category: string;
  requireAck: boolean;
  hasAcknowledged: boolean;
  publishedAt: string;
}

interface NotificationVm {
  id: string;
  type: string;
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

export default function InboxScreen() {
  const user = useAuthStore((s) => s.user);
  const viewingAsRole = useAuthStore((s) => s.viewingAsRole) ?? user?.role ?? Role.EMPLOYEE;
  const isHr = viewingAsRole === Role.HR_ADMIN || viewingAsRole === Role.SUPER_ADMIN;

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState<AnnouncementCategory>(AnnouncementCategory.HR_CIRCULAR);
  const [requireAck, setRequireAck] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [isErr, setIsErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const { confirmAction, showError, modalProps } = useActionFeedback();

  const { data: announcements = [], refetch: refetchAnn } = useQuery({
    queryKey: ['announcements'],
    queryFn: () => apiRequest<AnnouncementVm[]>('/announcements'),
  });

  const { data: inbox, refetch: refetchNotifs } = useQuery({
    queryKey: ['notifications'],
    queryFn: () =>
      apiRequest<{ items: NotificationVm[]; unreadCount: number }>('/notifications'),
  });

  const publishAnnouncement = () => {
    if (title.trim().length < 3 || body.trim().length < 5) {
      showError('Missing Details', 'Enter title (min 3 chars) and details (min 5 chars).');
      return;
    }
    confirmAction({
      title: 'Publish to Company?',
      message: `Broadcast "${title.trim()}" (${category.replace('_', ' ')}) to all employees?`,
      confirmLabel: 'Yes, Publish',
      cancelLabel: 'No',
      successTitle: 'Published',
      onConfirm: async () => {
        await apiRequest('/announcements', {
          method: 'POST',
          body: { title: title.trim(), body: body.trim(), category, requireAck },
        });
        setTitle('');
        setBody('');
        await Promise.all([refetchAnn(), refetchNotifs()]);
        return 'Announcement published and all target employees notified.';
      },
    });
  };

  const acknowledge = (id: string) => {
    confirmAction({
      title: 'Acknowledge Circular?',
      message: 'Confirm that you have read and understood this HR circular?',
      confirmLabel: 'Yes, Acknowledge',
      cancelLabel: 'No',
      successTitle: 'Acknowledged',
      onConfirm: async () => {
        await apiRequest(`/announcements/${id}/acknowledge`, { method: 'POST' });
        await refetchAnn();
        return 'Circular acknowledged.';
      },
    });
  };

  const markAllRead = () => {
    confirmAction({
      title: 'Mark All Read?',
      message: 'Mark all unread notifications as read?',
      confirmLabel: 'Yes, Mark Read',
      cancelLabel: 'No',
      successTitle: 'All Caught Up',
      onConfirm: async () => {
        await apiRequest('/notifications/read-all', { method: 'POST' });
        await refetchNotifs();
        return 'All notifications marked as read.';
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
      {isHr ? (
        <LedgerCard style={styles.card}>
          <Text style={Typography.h2}>Publish Announcement / Circular</Text>
          <View style={styles.chipRow}>
            {[
              AnnouncementCategory.HR_CIRCULAR,
              AnnouncementCategory.ANNOUNCEMENT,
              AnnouncementCategory.EVENT,
              AnnouncementCategory.HOLIDAY,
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
            value={title}
            onChangeText={setTitle}
            placeholder="Circular / Notice headline..."
            style={styles.input}
          />
          <TextInput
            value={body}
            onChangeText={setBody}
            placeholder="Full circular details..."
            multiline
            style={[styles.input, { minHeight: 72 }]}
          />
          <Pressable
            onPress={() => setRequireAck((v) => !v)}
            style={[styles.chip, requireAck && styles.chipActive]}
          >
            <Text style={[styles.chipText, requireAck && styles.chipTextActive]}>
              {requireAck ? '✓ Require Read Acknowledgement' : 'Optional Read Receipt'}
            </Text>
          </Pressable>
          {msg ? (
            <Text style={[Typography.caption, { color: isErr ? Colors.absentInk : Colors.presentInk, fontWeight: '600' }]}>
              {msg}
            </Text>
          ) : null}
          <Pressable
            disabled={busy}
            onPress={publishAnnouncement}
            style={[styles.ackBtn, busy && { opacity: 0.6 }]}
          >
            <Text style={styles.ackText}>{busy ? 'Publishing...' : 'Publish to Company'}</Text>
          </Pressable>
        </LedgerCard>
      ) : null}

      <Text style={Typography.micro}>COMPANY ANNOUNCEMENTS & HR CIRCULARS</Text>
      {announcements.length === 0 ? (
        <LedgerCard>
          <Text style={Typography.body}>No active announcements.</Text>
        </LedgerCard>
      ) : (
        announcements.map((a) => (
          <LedgerCard key={a.id} style={styles.card}>
            <View style={styles.row}>
              <StatusBadge label={a.category} tone={a.requireAck ? 'late' : 'leave'} />
              {a.requireAck ? (
                <StatusBadge
                  label={a.hasAcknowledged ? 'ACKNOWLEDGED' : 'ACK REQUIRED'}
                  tone={a.hasAcknowledged ? 'present' : 'absent'}
                />
              ) : null}
            </View>
            <Text style={Typography.h3}>{a.title}</Text>
            <Text style={Typography.body}>{a.body}</Text>
            {a.requireAck && !a.hasAcknowledged ? (
              <Pressable onPress={() => acknowledge(a.id)} style={styles.ackBtn}>
                <Text style={styles.ackText}>Mark as Read & Acknowledge</Text>
              </Pressable>
            ) : null}
          </LedgerCard>
        ))
      )}

      <View style={styles.headerRow}>
        <Text style={Typography.micro}>
          NOTIFICATIONS ({inbox?.unreadCount ?? 0} UNREAD)
        </Text>
        {(inbox?.unreadCount ?? 0) > 0 ? (
          <Pressable onPress={markAllRead}>
            <Text style={[Typography.caption, { color: Colors.brandPrimary, fontWeight: '700' }]}>
              Mark all read
            </Text>
          </Pressable>
        ) : null}
      </View>

      {(inbox?.items ?? []).map((n) => (
        <LedgerCard key={n.id} subtle={n.isRead} style={styles.card}>
          <View style={styles.row}>
            <Text style={Typography.micro}>{n.type}</Text>
            {!n.isRead ? <StatusBadge label="NEW" tone="present" /> : null}
          </View>
          <Text style={Typography.h3}>{n.title}</Text>
          <Text style={Typography.caption}>{n.body}</Text>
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
    alignSelf: 'flex-start',
  },
  chipActive: { backgroundColor: Colors.brandPrimary, borderColor: Colors.brandPrimary },
  chipText: { fontSize: 11, fontWeight: '700', color: Colors.inkPrimary },
  chipTextActive: { color: Colors.inkInverse },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: Spacing.sm,
  },
  ackBtn: {
    marginTop: 4,
    backgroundColor: Colors.brandPrimary,
    borderRadius: Radii.control,
    paddingVertical: 10,
    alignItems: 'center',
  },
  ackText: { color: Colors.inkInverse, fontWeight: '700', fontSize: 13 },
});
