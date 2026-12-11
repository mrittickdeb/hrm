import { create } from 'zustand';

export interface QueuedPunchItem {
  clientOfflineId: string;
  punchTimeIso: string;
  latitude: number;
  longitude: number;
  gpsAccuracyMeters: number;
  isMockLocation: boolean;
  attempts: number;
  lastError?: string;
}

interface OfflineQueueState {
  queuedPunches: QueuedPunchItem[];
  isSyncing: boolean;
  enqueuePunch: (item: Omit<QueuedPunchItem, 'attempts'>) => void;
  markSynced: (clientOfflineIds: string[]) => void;
  markFailed: (clientOfflineId: string, error: string) => void;
  setSyncing: (syncing: boolean) => void;
  clearAll: () => void;
}

export const useOfflinePunchStore = create<OfflineQueueState>((set) => ({
  queuedPunches: [],
  isSyncing: false,

  enqueuePunch: (item) =>
    set((state) => {
      if (state.queuedPunches.some((p) => p.clientOfflineId === item.clientOfflineId)) {
        return state;
      }
      return {
        queuedPunches: [...state.queuedPunches, { ...item, attempts: 0 }],
      };
    }),

  markSynced: (clientOfflineIds) =>
    set((state) => ({
      queuedPunches: state.queuedPunches.filter(
        (p) => !clientOfflineIds.includes(p.clientOfflineId),
      ),
    })),

  markFailed: (clientOfflineId, error) =>
    set((state) => ({
      queuedPunches: state.queuedPunches.map((p) =>
        p.clientOfflineId === clientOfflineId
          ? { ...p, attempts: p.attempts + 1, lastError: error }
          : p,
      ),
    })),

  setSyncing: (isSyncing) => set({ isSyncing }),
  clearAll: () => set({ queuedPunches: [], isSyncing: false }),
}));

export async function flushOfflinePunchQueue(
  submitBatch: (punches: QueuedPunchItem[]) => Promise<Array<{ clientOfflineId: string; status: 'SYNCED' | 'FAILED'; error?: string }>>,
): Promise<{ synced: number; failed: number }> {
  const store = useOfflinePunchStore.getState();
  if (store.isSyncing || store.queuedPunches.length === 0) {
    return { synced: 0, failed: 0 };
  }

  store.setSyncing(true);
  try {
    const batch = [...store.queuedPunches];
    const results = await submitBatch(batch);
    const syncedIds = results.filter((r) => r.status === 'SYNCED').map((r) => r.clientOfflineId);
    const failedItems = results.filter((r) => r.status === 'FAILED');

    if (syncedIds.length > 0) {
      store.markSynced(syncedIds);
    }
    for (const f of failedItems) {
      store.markFailed(f.clientOfflineId, f.error ?? 'Unknown error');
    }
    return { synced: syncedIds.length, failed: failedItems.length };
  } finally {
    store.setSyncing(false);
  }
}
