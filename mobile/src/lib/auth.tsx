/**
 * Penyedia autentikasi dual-mode (local_jwt & supabase) dengan pembersihan penuh
 * cache TanStack Query + token SecureStore saat 401, keluar, atau ganti akun (AP-01, U-15).
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { useQueryClient } from '@tanstack/react-query';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, configureApiClient, DEFAULT_API_BASE_URL, normalizeApiBaseUrl } from './api';
import { deleteSecureItem, getSecureItem, setSecureItem, STORAGE_KEYS } from './storage';
import type { AuthMode, MeResponseDto } from './types';

const DEFAULT_AUTH_MODE: AuthMode =
  process.env.EXPO_PUBLIC_AUTH_MODE === 'supabase' ? 'supabase' : 'local_jwt';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

let supabaseClient: SupabaseClient | null = null;
function getSupabaseClient(): SupabaseClient {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error(
      'EXPO_PUBLIC_SUPABASE_URL dan EXPO_PUBLIC_SUPABASE_ANON_KEY belum dikonfigurasi untuk mode Supabase.'
    );
  }
  if (!supabaseClient) {
    supabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }
  return supabaseClient;
}

interface AuthContextValue {
  isHydrating: boolean;
  isAuthenticated: boolean;
  authMode: AuthMode;
  apiBaseUrl: string;
  token: string | null;
  email: string | null;
  me: MeResponseDto | null;
  sessionNotice: string | null;
  hasSupabaseConfig: boolean;
  setApiBaseUrl: (url: string) => Promise<string>;
  setAuthMode: (mode: AuthMode) => Promise<void>;
  signInDev: (email: string, password?: string) => Promise<void>;
  signInSupabase: (email: string, password: string) => Promise<void>;
  refreshMe: () => Promise<MeResponseDto | null>;
  signOut: (notice?: string) => Promise<void>;
  clearNotice: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [isHydrating, setIsHydrating] = useState(true);
  const [authMode, setAuthModeState] = useState<AuthMode>(DEFAULT_AUTH_MODE);
  const [apiBaseUrl, setApiBaseUrlState] = useState<string>(DEFAULT_API_BASE_URL);
  const [token, setToken] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [me, setMe] = useState<MeResponseDto | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const apiBaseUrlRef = useRef(apiBaseUrl);
  const tokenRef = useRef<string | null>(token);
  const handlingUnauthorizedRef = useRef(false);

  apiBaseUrlRef.current = apiBaseUrl;
  tokenRef.current = token;

  const wipeSessionAndCache = useCallback(
    async (notice?: string) => {
      // Hapus seluruh cache React Query dan token sebelum menampilkan layar masuk (AP-01, U-15)
      queryClient.clear();
      tokenRef.current = null;
      setToken(null);
      setMe(null);
      setEmail(null);
      if (notice) {
        setSessionNotice(notice);
      }
      await Promise.all([
        deleteSecureItem(STORAGE_KEYS.AUTH_TOKEN),
        deleteSecureItem(STORAGE_KEYS.AUTH_EMAIL),
      ]);
      if (SUPABASE_URL && SUPABASE_ANON_KEY && supabaseClient) {
        try {
          await supabaseClient.auth.signOut();
        } catch {
          // Abaikan error signOut jarak jauh saat pembersihan lokal
        }
      }
    },
    [queryClient]
  );

  useEffect(() => {
    configureApiClient({
      getBaseUrl: () => apiBaseUrlRef.current,
      getToken: () => tokenRef.current,
      onUnauthorized: async () => {
        if (handlingUnauthorizedRef.current) return;
        handlingUnauthorizedRef.current = true;
        try {
          await wipeSessionAndCache('Sesi Anda telah berakhir. Silakan masuk kembali.');
        } finally {
          handlingUnauthorizedRef.current = false;
        }
      },
    });
  }, [wipeSessionAndCache]);

  const refreshMe = useCallback(async (): Promise<MeResponseDto | null> => {
    if (!tokenRef.current) return null;
    try {
      const profile = await api.getMe();
      setMe(profile);
      return profile;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [savedUrl, savedMode, savedToken, savedEmail] = await Promise.all([
          getSecureItem(STORAGE_KEYS.API_BASE_URL),
          getSecureItem(STORAGE_KEYS.AUTH_MODE),
          getSecureItem(STORAGE_KEYS.AUTH_TOKEN),
          getSecureItem(STORAGE_KEYS.AUTH_EMAIL),
        ]);

        if (!active) return;

        if (savedUrl) {
          const normalized = normalizeApiBaseUrl(savedUrl);
          apiBaseUrlRef.current = normalized;
          setApiBaseUrlState(normalized);
        }
        if (savedMode === 'local_jwt' || savedMode === 'supabase') {
          setAuthModeState(savedMode);
        }
        if (savedToken) {
          tokenRef.current = savedToken;
          setToken(savedToken);
          setEmail(savedEmail);
          try {
            const profile = await api.getMe();
            if (active) setMe(profile);
          } catch {
            if (active) {
              await wipeSessionAndCache();
            }
          }
        }
      } finally {
        if (active) setIsHydrating(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [wipeSessionAndCache]);

  const setApiBaseUrl = useCallback(async (raw: string) => {
    const normalized = normalizeApiBaseUrl(raw);
    apiBaseUrlRef.current = normalized;
    setApiBaseUrlState(normalized);
    await setSecureItem(STORAGE_KEYS.API_BASE_URL, normalized);
    return normalized;
  }, []);

  const setAuthMode = useCallback(async (mode: AuthMode) => {
    setAuthModeState(mode);
    await setSecureItem(STORAGE_KEYS.AUTH_MODE, mode);
  }, []);

  const establishSession = useCallback(
    async (newToken: string, userEmail: string, mode: AuthMode) => {
      // Bersihkan sisa cache akun sebelumnya saat berganti akun (AP-01, U-15)
      queryClient.clear();
      tokenRef.current = newToken;
      setToken(newToken);
      setEmail(userEmail);
      setAuthModeState(mode);
      setSessionNotice(null);

      await Promise.all([
        setSecureItem(STORAGE_KEYS.AUTH_TOKEN, newToken),
        setSecureItem(STORAGE_KEYS.AUTH_EMAIL, userEmail),
        setSecureItem(STORAGE_KEYS.AUTH_MODE, mode),
      ]);

      try {
        const profile = await api.getMe();
        setMe(profile);
      } catch (err) {
        await wipeSessionAndCache();
        throw err;
      }
    },
    [queryClient, wipeSessionAndCache]
  );

  const signInDev = useCallback(
    async (targetEmail: string, password?: string) => {
      const normalizedEmail = targetEmail.trim().toLowerCase();
      const loginRes = await api.devLogin(normalizedEmail, password);
      await establishSession(loginRes.access_token, normalizedEmail, 'local_jwt');
    },
    [establishSession]
  );

  const signInSupabase = useCallback(
    async (targetEmail: string, password: string) => {
      const client = getSupabaseClient();
      const normalizedEmail = targetEmail.trim().toLowerCase();
      const { data, error } = await client.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });
      if (error || !data.session?.access_token) {
        throw new Error(error?.message || 'Gagal masuk dengan akun Supabase.');
      }
      await establishSession(data.session.access_token, normalizedEmail, 'supabase');
    },
    [establishSession]
  );

  const signOut = useCallback(
    async (notice?: string) => {
      await wipeSessionAndCache(notice);
    },
    [wipeSessionAndCache]
  );

  const clearNotice = useCallback(() => setSessionNotice(null), []);

  return (
    <AuthContext.Provider
      value={{
        isHydrating,
        isAuthenticated: Boolean(token && me),
        authMode,
        apiBaseUrl,
        token,
        email,
        me,
        sessionNotice,
        hasSupabaseConfig: Boolean(SUPABASE_URL && SUPABASE_ANON_KEY),
        setApiBaseUrl,
        setAuthMode,
        signInDev,
        signInSupabase,
        refreshMe,
        signOut,
        clearNotice,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth harus dipakai di dalam AuthProvider.');
  }
  return ctx;
}
