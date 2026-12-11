import { beforeEach, describe, expect, it } from 'vitest';
import { Role } from '@sukhochaya/shared';
import { getTabsForRole } from '../src/utils/roleTabs.js';
import { flushOfflinePunchQueue, useOfflinePunchStore } from '../src/stores/offlineQueue.js';
import { Colors } from '../src/theme/tokens.js';
import { resolveApiBaseUrl } from '../src/config/apiUrl.js';

describe('@sukhochaya/mobile role navigation & offline punch queue', () => {
  beforeEach(() => {
    useOfflinePunchStore.getState().clearAll();
  });

  it('configures role-adaptive tabs cleanly for Employee, Manager, and HR Admin', () => {
    const empTabs = getTabsForRole(Role.EMPLOYEE);
    expect(empTabs.find((t) => t.name === 'people')?.visible).toBe(false);
    expect(empTabs.find((t) => t.name === 'index')?.title).toBe('Home');

    const mgrTabs = getTabsForRole(Role.MANAGER);
    expect(mgrTabs.find((t) => t.name === 'people')?.visible).toBe(true);
    expect(mgrTabs.find((t) => t.name === 'attendance')?.title).toBe('Approvals');

    const hrTabs = getTabsForRole(Role.HR_ADMIN);
    expect(hrTabs.find((t) => t.name === 'index')?.title).toBe('Cockpit');
    expect(hrTabs.find((t) => t.name === 'payroll')?.title).toBe('Payroll');
  });

  it('deduplicates offline punches and retains failed punches while clearing synced ones', async () => {
    const store = useOfflinePunchStore.getState();
    store.enqueuePunch({
      clientOfflineId: '11111111-1111-4111-8111-111111111111',
      punchTimeIso: '2026-12-11T09:30:00+05:30',
      latitude: 22.5726,
      longitude: 88.1872,
      gpsAccuracyMeters: 15,
      isMockLocation: false,
    });
    // Duplicate UUID enqueue must be ignored
    store.enqueuePunch({
      clientOfflineId: '11111111-1111-4111-8111-111111111111',
      punchTimeIso: '2026-12-11T09:30:00+05:30',
      latitude: 22.5726,
      longitude: 88.1872,
      gpsAccuracyMeters: 15,
      isMockLocation: false,
    });
    store.enqueuePunch({
      clientOfflineId: '22222222-2222-4222-8222-222222222222',
      punchTimeIso: '2026-12-11T18:30:00+05:30',
      latitude: 22.5726,
      longitude: 88.1872,
      gpsAccuracyMeters: 18,
      isMockLocation: false,
    });

    expect(useOfflinePunchStore.getState().queuedPunches).toHaveLength(2);

    const summary = await flushOfflinePunchQueue(async (batch) =>
      batch.map((p) =>
        p.clientOfflineId.startsWith('1111')
          ? { clientOfflineId: p.clientOfflineId, status: 'SYNCED' }
          : {
              clientOfflineId: p.clientOfflineId,
              status: 'FAILED',
              error: 'Payroll locked',
            },
      ),
    );

    expect(summary).toEqual({ synced: 1, failed: 1 });
    const remaining = useOfflinePunchStore.getState().queuedPunches;
    expect(remaining).toHaveLength(1);
    expect(remaining[0]!.attempts).toBe(1);
    expect(remaining[0]!.lastError).toBe('Payroll locked');
  });

  it('uses warm Tactile Ledger color tokens', () => {
    expect(Colors.canvas).toBe('#F6F5F0');
    expect(Colors.brandPrimary).toBe('#0F5132');
  });

  it('auto-detects current LAN API host from Expo Metro hostUri while ignoring tunnel hosts', () => {
    expect(
      resolveApiBaseUrl({
        envUrl: 'http://192.168.0.101:4000/api/v1',
        hostUri: '10.13.102.201:8081',
      }),
    ).toBe('http://10.13.102.201:4000/api/v1');

    expect(
      resolveApiBaseUrl({
        envUrl: 'http://10.13.102.201:4000/api/v1',
        hostUri: 'abc123.exp.direct:80',
      }),
    ).toBe('http://10.13.102.201:4000/api/v1');

    expect(
      resolveApiBaseUrl({
        envUrl: 'https://api.sukhochaya.in/api/v1/',
        hostUri: '10.13.102.201:8081',
      }),
    ).toBe('https://api.sukhochaya.in/api/v1');
  });
});
