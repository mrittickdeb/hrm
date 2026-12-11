import Constants from 'expo-constants';
import { resolveApiBaseUrl } from './apiUrl';

const debuggerHost =
  Constants.expoConfig?.hostUri ??
  (Constants as unknown as { manifest2?: { extra?: { expoGo?: { debuggerHost?: string } } } })
    .manifest2?.extra?.expoGo?.debuggerHost ??
  null;

export const API_BASE_URL = resolveApiBaseUrl({
  envUrl: process.env.EXPO_PUBLIC_API_URL,
  hostUri: debuggerHost,
});
