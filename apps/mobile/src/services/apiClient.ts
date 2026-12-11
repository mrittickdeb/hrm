import { useAuthStore } from '../stores/authStore';
import { API_BASE_URL } from '../config/apiConfig';

const REQUEST_TIMEOUT_MS = 12_000;

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    idempotencyKey?: string;
    skipAuth?: boolean;
  } = {},
): Promise<T> {
  const { accessToken } = useAuthStore.getState();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Device-Id': 'skc-mobile-device-01',
  };

  if (!options.skipAuth && accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    throw new ApiClientError(
      0,
      isAbort ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR',
      isAbort
        ? `Request timed out reaching ${API_BASE_URL}. Check that the API server is running on port 4000.`
        : `Cannot reach API server at ${API_BASE_URL}. Ensure your phone and computer are on the same network and pnpm dev:api is running.`,
    );
  } finally {
    clearTimeout(timer);
  }

  const rawText = await res.text();
  let json: {
    success?: boolean;
    data?: T;
    error?: { code?: string; message?: string };
  } = {};

  if (rawText) {
    try {
      json = JSON.parse(rawText);
    } catch {
      throw new ApiClientError(
        res.status,
        'INVALID_RESPONSE',
        `Unexpected response from server (HTTP ${res.status})`,
      );
    }
  }

  if (!res.ok || !json.success) {
    throw new ApiClientError(
      res.status,
      json.error?.code ?? 'API_ERROR',
      json.error?.message ?? `Request failed (HTTP ${res.status})`,
    );
  }

  return json.data as T;
}
