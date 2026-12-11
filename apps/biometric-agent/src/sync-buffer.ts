import fs from 'node:fs/promises';
import path from 'node:path';
import { signBiometricPayload } from './signer.js';

export interface LocalPunchRecord {
  externalPunchId: string;
  biometricUserId: string;
  punchTimeIso: string;
}

export interface AgentState {
  lastCursor: string | null;
  pendingBuffer: LocalPunchRecord[];
}

export type BatchTransport = (params: {
  rawBody: string;
  headers: Record<string, string>;
}) => Promise<{ ok: boolean; status: number }>;

export class BiometricSyncBuffer {
  private state: AgentState = { lastCursor: null, pendingBuffer: [] };

  constructor(private readonly stateFilePath: string) {}

  async load(): Promise<AgentState> {
    try {
      const raw = await fs.readFile(this.stateFilePath, 'utf8');
      this.state = JSON.parse(raw) as AgentState;
    } catch {
      this.state = { lastCursor: null, pendingBuffer: [] };
    }
    return this.state;
  }

  private async persist(): Promise<void> {
    await fs.mkdir(path.dirname(this.stateFilePath), { recursive: true });
    const tmp = `${this.stateFilePath}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(this.state, null, 2), 'utf8');
    await fs.rename(tmp, this.stateFilePath);
  }

  getSnapshot(): AgentState {
    return {
      lastCursor: this.state.lastCursor,
      pendingBuffer: [...this.state.pendingBuffer],
    };
  }

  /**
   * Buffers newly polled biometric logs locally BEFORE attempting network upload,
   * deduplicating by externalPunchId so power/network drops never lose or duplicate records.
   */
  async enqueuePolledPunches(punches: LocalPunchRecord[], nextCursor?: string): Promise<number> {
    const existingIds = new Set(this.state.pendingBuffer.map((p) => p.externalPunchId));
    let added = 0;
    for (const p of punches) {
      if (!existingIds.has(p.externalPunchId)) {
        this.state.pendingBuffer.push(p);
        existingIds.add(p.externalPunchId);
        added += 1;
      }
    }
    if (nextCursor) {
      this.state.lastCursor = nextCursor;
    }
    await this.persist();
    return added;
  }

  /**
   * Flushes pending buffer in batches of <= 200 punches with HMAC-SHA256 signatures.
   * Stops immediately on network/5xx error and keeps remaining punches safely buffered.
   */
  async flush(params: {
    deviceCode: string;
    deviceSecret: string;
    transport: BatchTransport;
    batchSize?: number;
  }): Promise<{ uploaded: number; remaining: number }> {
    const chunkSize = Math.min(200, Math.max(1, params.batchSize ?? 200));
    let uploaded = 0;

    while (this.state.pendingBuffer.length > 0) {
      const batch = this.state.pendingBuffer.slice(0, chunkSize);
      const signed = signBiometricPayload({
        deviceCode: params.deviceCode,
        deviceSecret: params.deviceSecret,
        payload: {
          punches: batch,
          syncCursor: this.state.lastCursor ?? undefined,
        },
      });

      try {
        const res = await params.transport({
          rawBody: signed.rawBody,
          headers: signed.headers,
        });
        if (!res.ok) {
          break;
        }
        this.state.pendingBuffer = this.state.pendingBuffer.slice(batch.length);
        uploaded += batch.length;
        await this.persist();
      } catch {
        break;
      }
    }

    return { uploaded, remaining: this.state.pendingBuffer.length };
  }
}
