import crypto from 'node:crypto';

export function signBiometricPayload(params: {
  deviceCode: string;
  deviceSecret: string;
  payload: unknown;
  timestampMs?: string;
}): {
  rawBody: string;
  headers: {
    'Content-Type': 'application/json';
    'X-Device-Code': string;
    'X-Timestamp': string;
    'X-Signature': string;
  };
} {
  const timestamp = params.timestampMs ?? String(Date.now());
  const rawBody = JSON.stringify(params.payload);
  const signature = crypto
    .createHmac('sha256', params.deviceSecret)
    .update(`${timestamp}.${rawBody}`, 'utf8')
    .digest('hex');

  return {
    rawBody,
    headers: {
      'Content-Type': 'application/json',
      'X-Device-Code': params.deviceCode,
      'X-Timestamp': timestamp,
      'X-Signature': signature,
    },
  };
}
