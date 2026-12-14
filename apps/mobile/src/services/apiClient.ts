import { useAuthStore } from '../stores/authStore';
import { API_BASE_URL } from '../config/apiConfig';

const REQUEST_TIMEOUT_MS = 45_000;
const DEVICE_ID = 'skc-mobile-device-01';

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

let refreshInFlight: Promise<boolean> | null = null;

async function refreshSessionToken(): Promise<boolean> {
  if (refreshInFlight) {
    return refreshInFlight;
  }

  refreshInFlight = (async () => {
    const { refreshToken, user, setSession, clearSession } = useAuthStore.getState();
    if (!refreshToken || !user) {
      return false;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': DEVICE_ID,
        },
        body: JSON.stringify({ refreshToken, deviceId: DEVICE_ID }),
        signal: controller.signal,
      });

      const rawText = await res.text();
      if (!res.ok || !rawText) {
        await clearSession();
        return false;
      }

      const json = JSON.parse(rawText) as {
        success?: boolean;
        data?: { accessToken?: string; refreshToken?: string };
      };

      if (!json.success || !json.data?.accessToken || !json.data?.refreshToken) {
        await clearSession();
        return false;
      }

      await setSession({
        accessToken: json.data.accessToken,
        refreshToken: json.data.refreshToken,
        user,
      });
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    idempotencyKey?: string;
    skipAuth?: boolean;
    _isRetry?: boolean;
  } = {},
): Promise<T> {
  const { accessToken } = useAuthStore.getState();
  const headers: Record<string, string> = {
    'X-Device-Id': DEVICE_ID,
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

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

  if (res.status === 401 && !options.skipAuth && !options._isRetry) {
    const refreshed = await refreshSessionToken();
    if (refreshed) {
      return apiRequest<T>(path, { ...options, _isRetry: true });
    }
    throw new ApiClientError(401, 'UNAUTHORIZED', 'Session expired. Please sign in again.');
  }

  const rawText = await res.text();
  let json: {
    success?: boolean;
    data?: T;
    error?: {
      code?: string;
      message?: string;
      details?: {
        issues?: {
          fieldErrors?: Record<string, string[] | undefined>;
          formErrors?: string[];
        };
      };
    };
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
    const fieldErrors = json.error?.details?.issues?.fieldErrors;
    const firstFieldMsg = fieldErrors
      ? Object.entries(fieldErrors)
          .flatMap(([field, msgs]) => (msgs && msgs[0] ? [`${field}: ${msgs[0]}`] : []))
          .at(0)
      : undefined;
    const firstFormMsg = json.error?.details?.issues?.formErrors?.[0];
    const detailedMsg = firstFieldMsg ?? firstFormMsg ?? json.error?.message;

    throw new ApiClientError(
      res.status,
      json.error?.code ?? 'API_ERROR',
      detailedMsg ?? `Request failed (HTTP ${res.status})`,
    );
  }

  return json.data as T;
}
