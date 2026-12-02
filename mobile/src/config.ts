import { Platform } from 'react-native';

/**
 * Central app configuration.
 *
 * API base URL resolution (first match wins):
 *   1. Value saved by the user in Settings → Server (persisted on device)
 *   2. EXPO_PUBLIC_API_URL at build time (e.g. EXPO_PUBLIC_API_URL=http://192.168.1.20:8000)
 *   3. Platform default: Android emulator → 10.0.2.2, web → localhost
 *
 * API mode:
 *   'live' — talks to the FastAPI backend (default)
 *   'mock' — in-memory demo data, NO backend and NO real AI. Clearly labelled in the UI.
 *            Selectable in Settings or with EXPO_PUBLIC_API_MODE=mock.
 */
export const DEFAULT_API_URL: string =
  process.env.EXPO_PUBLIC_API_URL ||
  (Platform.OS === 'android' ? 'http://10.0.2.2:8000' : 'http://localhost:8000');

export type ApiMode = 'live' | 'mock';
export const DEFAULT_API_MODE: ApiMode = process.env.EXPO_PUBLIC_API_MODE === 'mock' ? 'mock' : 'live';

export const REQUEST_TIMEOUT_MS = 20000;
export const ML_REQUEST_TIMEOUT_MS = 60000;
export const MAX_IMAGE_SIDE = 1280;
export const APP_VERSION = '1.0.0';
