import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * Secrets (refresh/access tokens) → expo-secure-store (Android Keystore-backed).
 * On web (used only for development/testing) SecureStore is unavailable, so
 * localStorage is used instead.
 */
export const secure = {
  async get(key: string): Promise<string | null> {
    try {
      if (Platform.OS === 'web') return globalThis.localStorage?.getItem(key) ?? null;
      return await SecureStore.getItemAsync(key);
    } catch {
      return null;
    }
  },
  async set(key: string, value: string): Promise<void> {
    if (Platform.OS === 'web') return void globalThis.localStorage?.setItem(key, value);
    await SecureStore.setItemAsync(key, value);
  },
  async remove(key: string): Promise<void> {
    try {
      if (Platform.OS === 'web') return void globalThis.localStorage?.removeItem(key);
      await SecureStore.deleteItemAsync(key);
    } catch {
      /* ignore */
    }
  },
};

/** Non-secret preferences (server URL, mode, onboarding flag). */
export const prefs = {
  async get<T>(key: string, fallback: T): Promise<T> {
    try {
      const v = await AsyncStorage.getItem(key);
      return v == null ? fallback : (JSON.parse(v) as T);
    } catch {
      return fallback;
    }
  },
  async set(key: string, value: unknown) {
    try {
      await AsyncStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* ignore */
    }
  },
};

export const KEYS = {
  refresh: 'aira.refresh_token',
  access: 'aira.access_token',
  user: 'aira.user',
  apiUrl: 'aira.api_url',
  apiMode: 'aira.api_mode',
  onboarded: 'aira.onboarded',
  role: 'aira.selected_role',
  notifPrefs: 'aira.notif_prefs',
};
