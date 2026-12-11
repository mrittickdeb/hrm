import path from 'node:path';
import { BiometricSyncBuffer, type LocalPunchRecord } from './sync-buffer.js';
import { signBiometricPayload } from './signer.js';

export interface AgentConfig {
  apiBaseUrl: string;
  deviceCode: string;
  deviceSecret: string;
  stateFile: string;
  pollIntervalMs: number;
}

export async function runSyncCycle(
  config: AgentConfig,
  pollDeviceLogs: (sinceCursor: string | null) => Promise<{ punches: LocalPunchRecord[]; nextCursor?: string }>,
) {
  const buffer = new BiometricSyncBuffer(config.stateFile);
  await buffer.load();

  const polled = await pollDeviceLogs(buffer.getSnapshot().lastCursor);
  if (polled.punches.length > 0) {
    await buffer.enqueuePolledPunches(polled.punches, polled.nextCursor);
  }

  const flushRes = await buffer.flush({
    deviceCode: config.deviceCode,
    deviceSecret: config.deviceSecret,
    transport: async ({ rawBody, headers }) => {
      const res = await fetch(`${config.apiBaseUrl}/biometric/ingest`, {
        method: 'POST',
        headers,
        body: rawBody,
      });
      return { ok: res.ok, status: res.status };
    },
  });

  // Send heartbeat with remaining queue depth
  const hbSigned = signBiometricPayload({
    deviceCode: config.deviceCode,
    deviceSecret: config.deviceSecret,
    payload: {
      queueDepth: flushRes.remaining,
      agentVersion: '1.0.0',
      syncCursor: buffer.getSnapshot().lastCursor ?? undefined,
    },
  });
  await fetch(`${config.apiBaseUrl}/biometric/heartbeat`, {
    method: 'POST',
    headers: hbSigned.headers,
    body: hbSigned.rawBody,
  }).catch(() => undefined);

  return flushRes;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const cfg: AgentConfig = {
    apiBaseUrl: process.env.HRMS_API_URL ?? 'http://localhost:4000/api/v1',
    deviceCode: process.env.BIOMETRIC_DEVICE_CODE ?? 'GATE-01',
    deviceSecret: process.env.BIOMETRIC_DEVICE_SECRET ?? '',
    stateFile: process.env.BIOMETRIC_STATE_FILE ?? path.resolve(process.cwd(), 'agent-state.json'),
    pollIntervalMs: Number(process.env.POLL_INTERVAL_MS ?? 60_000),
  };

  console.log(`Sukhochaya Biometric Sync Agent started for device ${cfg.deviceCode}`);
  setInterval(() => {
    void runSyncCycle(cfg, async () => ({ punches: [] }));
  }, cfg.pollIntervalMs);
}
