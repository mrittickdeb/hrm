export interface PushMessageInput {
  expoToken: string;
  title: string;
  body: string;
  deepLink?: string | null;
}

export interface PushTicketResult {
  status: 'ok' | 'error';
  details?: { error?: string };
}

export type PushTransport = (
  batch: Array<{
    to: string;
    sound: 'default';
    title: string;
    body: string;
    data?: Record<string, unknown>;
  }>,
) => Promise<PushTicketResult[]>;

const EXPO_BATCH_LIMIT = 100;

export async function dispatchExpoPushBatch(params: {
  messages: PushMessageInput[];
  transport?: PushTransport;
  onInvalidTokens?: (staleTokens: string[]) => Promise<void>;
}): Promise<{ sentCount: number; invalidatedTokens: string[] }> {
  const validMessages = params.messages.filter((m) =>
    m.expoToken.startsWith('ExponentPushToken[') || m.expoToken.startsWith('ExpoPushToken['),
  );
  if (validMessages.length === 0) {
    return { sentCount: 0, invalidatedTokens: [] };
  }

  const transport: PushTransport =
    params.transport ??
    (async (batch) => {
      const res = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(batch),
      });
      if (!res.ok) return batch.map(() => ({ status: 'error' as const }));
      const json = (await res.json()) as { data?: PushTicketResult[] };
      return json.data ?? [];
    });

  let sentCount = 0;
  const invalidatedTokens: string[] = [];

  for (let i = 0; i < validMessages.length; i += EXPO_BATCH_LIMIT) {
    const chunk = validMessages.slice(i, i + EXPO_BATCH_LIMIT);
    const payload = chunk.map((m) => ({
      to: m.expoToken,
      sound: 'default' as const,
      title: m.title,
      body: m.body,
      data: m.deepLink ? { deepLink: m.deepLink } : undefined,
    }));

    const tickets = await transport(payload);
    tickets.forEach((ticket, idx) => {
      if (ticket.status === 'ok') {
        sentCount += 1;
      } else if (ticket.details?.error === 'DeviceNotRegistered') {
        invalidatedTokens.push(chunk[idx]!.expoToken);
      }
    });
  }

  if (invalidatedTokens.length > 0 && params.onInvalidTokens) {
    await params.onInvalidTokens(invalidatedTokens);
  }

  return { sentCount, invalidatedTokens };
}
