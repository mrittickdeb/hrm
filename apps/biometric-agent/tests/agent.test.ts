import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { BiometricSyncBuffer } from '../src/sync-buffer.js';
import { signBiometricPayload } from '../src/signer.js';

describe('@sukhochaya/biometric-agent offline buffer & HMAC signer', () => {
  const tmpFile = path.join(os.tmpdir(), `skc-bio-test-${Date.now()}.json`);

  afterEach(async () => {
    await fs.rm(tmpFile, { force: true });
  });

  it('buffers punches during 24h internet outage and flushes cleanly in batches on reconnect', async () => {
    const buf = new BiometricSyncBuffer(tmpFile);
    await buf.load();

    await buf.enqueuePolledPunches(
      [
        { externalPunchId: 'p_1', biometricUserId: '1004', punchTimeIso: '2026-12-11T06:00:00+05:30' },
        { externalPunchId: 'p_2', biometricUserId: '1004', punchTimeIso: '2026-12-11T14:05:00+05:30' },
        { externalPunchId: 'p_2', biometricUserId: '1004', punchTimeIso: '2026-12-11T14:05:00+05:30' }, // duplicate skipped
      ],
      'cursor_20261211_1405',
    );
    expect(buf.getSnapshot().pendingBuffer).toHaveLength(2);

    // Simulate network outage
    const failedFlush = await buf.flush({
      deviceCode: 'GATE-01',
      deviceSecret: 'secret_123',
      transport: async () => {
        throw new Error('ECONNREFUSED');
      },
    });
    expect(failedFlush).toEqual({ uploaded: 0, remaining: 2 });

    // Reload from disk (simulates factory PC reboot) -> punches are still safe!
    const reloaded = new BiometricSyncBuffer(tmpFile);
    await reloaded.load();
    expect(reloaded.getSnapshot().pendingBuffer).toHaveLength(2);

    // Network restores -> flushes in 1-item batches
    const successFlush = await reloaded.flush({
      deviceCode: 'GATE-01',
      deviceSecret: 'secret_123',
      batchSize: 1,
      transport: async ({ rawBody, headers }) => {
        const expected = crypto
          .createHmac('sha256', 'secret_123')
          .update(`${headers['X-Timestamp']}.${rawBody}`)
          .digest('hex');
        expect(headers['X-Signature']).toBe(expected);
        return { ok: true, status: 200 };
      },
    });
    expect(successFlush).toEqual({ uploaded: 2, remaining: 0 });
  });

  it('produces valid HMAC-SHA256 headers', () => {
    const signed = signBiometricPayload({
      deviceCode: 'GATE-01',
      deviceSecret: 'topsecret',
      payload: { punches: [] },
      timestampMs: '1700000000000',
    });
    expect(signed.headers['X-Device-Code']).toBe('GATE-01');
    expect(signed.headers['X-Signature']).toHaveLength(64);
  });
});
