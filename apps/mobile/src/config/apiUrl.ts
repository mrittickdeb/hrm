/**
 * Resolves the API base URL for mobile requests.
 *
 * When running in Expo Go / Metro over LAN, `hostUri` reflects the machine's
 * current Wi-Fi / hotspot IP (for example `10.13.102.201:8081`), preventing
 * stale `.env` LAN IPs from hanging requests when switching networks.
 */
export function resolveApiBaseUrl(params: {
  envUrl?: string;
  hostUri?: string | null;
  apiPort?: number;
}): string {
  const port = params.apiPort ?? 4000;
  const envUrl = params.envUrl?.trim();

  if (envUrl && /^https:\/\//i.test(envUrl)) {
    return envUrl.replace(/\/+$/, '');
  }

  const host = params.hostUri?.split(':')[0]?.trim();
  if (
    host &&
    !host.endsWith('.exp.direct') &&
    !host.endsWith('.expo.dev') &&
    !host.endsWith('.ngrok.io')
  ) {
    return `http://${host}:${port}/api/v1`;
  }

  if (envUrl) {
    return envUrl.replace(/\/+$/, '');
  }

  return `http://localhost:${port}/api/v1`;
}
