export type AuthMode = 'local_jwt' | 'supabase';

export function getAuthMode(): AuthMode {
  const raw = (process.env.AUTH_MODE ?? 'local_jwt').trim().toLowerCase();
  if (raw === 'supabase') {
    return 'supabase';
  }
  return 'local_jwt';
}

export function getDatabaseUrl(): string {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error('DATABASE_URL environment variable is not set');
  }
  return url;
}

export function getLocalJwtSecret(): Uint8Array {
  const secret = process.env.LOCAL_JWT_SECRET?.trim();
  if (!secret) {
    throw new Error('LOCAL_JWT_SECRET environment variable is not set');
  }
  return new TextEncoder().encode(secret);
}

export function getSupabaseConfig(): { url: string; anonKey: string } {
  const url = process.env.SUPABASE_URL?.trim();
  const anonKey = process.env.SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey) {
    throw new Error('SUPABASE_URL and SUPABASE_ANON_KEY must be set when AUTH_MODE=supabase');
  }
  return { url, anonKey };
}

export function getClockMaxFutureSkewSec(): number {
  const raw = process.env.CLOCK_MAX_FUTURE_SKEW_SEC;
  if (!raw) {
    return 300;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return 300;
  }
  return parsed;
}
