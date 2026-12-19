/**
 * Penyimpanan aman menggunakan expo-secure-store dengan fallback memori/localStorage
 * khusus saat dijalankan di target web (untuk pratinjau cepat).
 */
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const memoryFallback = new Map<string, string>();

export const STORAGE_KEYS = {
  API_BASE_URL: 'sheep_recording_api_base_url',
  AUTH_TOKEN: 'sheep_recording_auth_token',
  AUTH_MODE: 'sheep_recording_auth_mode',
  AUTH_EMAIL: 'sheep_recording_auth_email',
} as const;

export async function getSecureItem(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem(key);
      }
    } catch {
      return memoryFallback.get(key) ?? null;
    }
    return memoryFallback.get(key) ?? null;
  }
  return SecureStore.getItemAsync(key);
}

export async function setSecureItem(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(key, value);
        return;
      }
    } catch {
      memoryFallback.set(key, value);
      return;
    }
    memoryFallback.set(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

export async function deleteSecureItem(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(key);
      }
    } catch {
      // Abaikan error penyimpanan web
    }
    memoryFallback.delete(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}
