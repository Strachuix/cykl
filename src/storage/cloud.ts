import type { DailyLog, UserSettings } from '../domain/types';

const SESSION_KEY = 'cykl-cloud-session';
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL?.replace(/\/+$/, '');
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

export interface CloudSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  userId: string;
  email: string;
}

export interface CloudProfile {
  settings: UserSettings;
  logs: DailyLog[];
}

function configuration(): { url: string; key: string } {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error('Synchronizacja online nie jest skonfigurowana. Ustaw VITE_SUPABASE_URL i VITE_SUPABASE_ANON_KEY.');
  }
  return { url: SUPABASE_URL, key: SUPABASE_ANON_KEY };
}

export function isCloudConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}

export function currentCloudSession(): CloudSession | null {
  try {
    const stored = localStorage.getItem(SESSION_KEY);
    if (!stored) return null;
    const session = JSON.parse(stored) as CloudSession;
    return session.accessToken && session.refreshToken && session.userId ? session : null;
  } catch {
    return null;
  }
}

function persistSession(session: CloudSession | null): void {
  if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  else localStorage.removeItem(SESSION_KEY);
}

async function responseJson(response: Response): Promise<unknown> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const details = body && typeof body === 'object'
      ? 'msg' in body ? body.msg : 'message' in body ? body.message : 'error_description' in body ? body.error_description : null
      : null;
    throw new Error(typeof details === 'string' ? details : 'Nie udało się połączyć z usługą online.');
  }
  return body;
}

function readSession(value: unknown): CloudSession {
  if (!value || typeof value !== 'object' || !('access_token' in value) ||
      typeof value.access_token !== 'string' || !('refresh_token' in value) ||
      typeof value.refresh_token !== 'string' || !('user' in value) ||
      !value.user || typeof value.user !== 'object' || !('id' in value.user) ||
      typeof value.user.id !== 'string') {
    throw new Error('Usługa nie zwróciła prawidłowej sesji logowania.');
  }
  const result = value as {
    access_token: string; refresh_token: string; expires_at?: number; expires_in?: number;
    user: { id: string; email?: string };
  };
  return {
    accessToken: result.access_token,
    refreshToken: result.refresh_token,
    expiresAt: result.expires_at ?? Date.now() / 1000 + (result.expires_in ?? 3600),
    userId: result.user.id,
    email: result.user.email ?? '',
  };
}

async function authRequest(path: string, body: unknown): Promise<unknown> {
  const { url, key } = configuration();
  return responseJson(await fetch(`${url}/auth/v1/${path}`, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }));
}

export async function registerCloudAccount(email: string, password: string): Promise<CloudSession | null> {
  const response = await authRequest('signup', { email, password });
  if (response && typeof response === 'object' && 'access_token' in response &&
      typeof response.access_token === 'string' && response.access_token.length > 0) {
    const session = readSession(response);
    persistSession(session);
    return session;
  }
  return null;
}

export async function signInCloudAccount(email: string, password: string): Promise<CloudSession> {
  const session = readSession(await authRequest('token?grant_type=password', { email, password }));
  persistSession(session);
  return session;
}

export async function signOutCloudAccount(): Promise<void> {
  const session = currentCloudSession();
  if (session) {
    try {
      const { url, key } = configuration();
      await fetch(`${url}/auth/v1/logout`, {
        method: 'POST',
        headers: { apikey: key, Authorization: 'Bearer ' + session.accessToken },
      });
    } finally {
      persistSession(null);
    }
  }
}

async function activeSession(): Promise<CloudSession> {
  const session = currentCloudSession();
  if (!session) throw new Error('Zaloguj się, aby użyć synchronizacji online.');
  if (session.expiresAt > Date.now() / 1000 + 60) return session;
  const renewed = readSession(await authRequest('token?grant_type=refresh_token', { refresh_token: session.refreshToken }));
  persistSession(renewed);
  return renewed;
}

async function databaseRequest(path: string, init: RequestInit = {}): Promise<unknown> {
  const session = await activeSession();
  const { url, key } = configuration();
  const headers = new Headers(init.headers);
  headers.set('apikey', key);
  headers.set('Authorization', 'Bearer ' + session.accessToken);
  if (init.body) headers.set('Content-Type', 'application/json');
  return responseJson(await fetch(`${url}/rest/v1/${path}`, { ...init, headers }));
}

export function makeCloudProfile(settings: UserSettings, logs: DailyLog[]): CloudProfile {
  return {
    settings: { ...settings, pinEnabled: false, pinSalt: null, pinHash: null },
    logs,
  };
}

export async function readCloudProfile(): Promise<CloudProfile | null> {
  const session = await activeSession();
  const rows = await databaseRequest(
    `profiles?select=profile_data&user_id=eq.${encodeURIComponent(session.userId)}&limit=1`,
  );
  if (!Array.isArray(rows) || !rows.length) return null;
  const profile = (rows[0] as { profile_data?: unknown }).profile_data;
  if (!isCloudProfile(profile)) throw new Error('Dane profilu online mają nieprawidłowy format.');
  return profile;
}

export async function writeCloudProfile(profile: CloudProfile): Promise<void> {
  const session = await activeSession();
  await databaseRequest('profiles?on_conflict=user_id', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ user_id: session.userId, profile_data: profile, updated_at: new Date().toISOString() }),
  });
}

export async function createReadOnlyShare(profile: CloudProfile): Promise<string> {
  const session = await activeSession();
  const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
  const token = Array.from(tokenBytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
  const tokenHash = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
  await databaseRequest('shares?on_conflict=owner_id', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ owner_id: session.userId, token_hash: tokenHash, snapshot: profile }),
  });
  const shareUrl = new URL(window.location.href);
  shareUrl.search = '';
  shareUrl.hash = new URLSearchParams({ share: token }).toString();
  return shareUrl.toString();
}

export async function revokeReadOnlyShare(): Promise<void> {
  const session = await activeSession();
  await databaseRequest(`shares?owner_id=eq.${encodeURIComponent(session.userId)}`, { method: 'DELETE' });
}

export async function readSharedProfile(token: string): Promise<CloudProfile> {
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('Link udostępniania jest nieprawidłowy.');
  const { url, key } = configuration();
  const result = await responseJson(await fetch(`${url}/rest/v1/rpc/read_shared_profile`, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ share_token: token }),
  }));
  if (!isCloudProfile(result)) throw new Error('Link jest nieważny lub został wycofany.');
  return result;
}

export function isCloudProfile(value: unknown): value is CloudProfile {
  if (!value || typeof value !== 'object' || !('settings' in value) || !('logs' in value) ||
      !Array.isArray(value.logs) || !value.settings || typeof value.settings !== 'object') return false;
  const settings = value.settings as Partial<UserSettings>;
  if (settings.id !== 'current' ||
      !['health_tracking', 'trying_to_conceive', 'avoiding_pregnancy'].includes(settings.goalMode ?? '') ||
      !['C', 'F'].includes(settings.tempUnit ?? '') ||
      !Number.isInteger(settings.defaultLutealDays) || settings.defaultLutealDays! < 8 || settings.defaultLutealDays! > 20 ||
      !Number.isInteger(settings.cycleLookbackN) || settings.cycleLookbackN! < 1 || settings.cycleLookbackN! > 24 ||
      !['auto', 'light', 'dark'].includes(settings.themeMode ?? '')) return false;
  return value.logs.every((log: unknown) => {
    if (!log || typeof log !== 'object' || !('logDate' in log) || typeof log.logDate !== 'string' ||
        !isValidCloudDate(log.logDate) || !('bleedingLevel' in log) ||
        !['none', 'spotting', 'light', 'medium', 'heavy'].includes(String(log.bleedingLevel)) ||
        !('isPeriodStart' in log) || typeof log.isPeriodStart !== 'boolean' ||
        !('dailyNote' in log) || typeof log.dailyNote !== 'string' ||
        !('lhTests' in log) || !Array.isArray(log.lhTests) ||
        !('symptoms' in log) || !Array.isArray(log.symptoms)) return false;
    if ('bbt' in log && log.bbt !== null) {
      if (typeof log.bbt !== 'object' || !('temperatureC' in log.bbt) ||
          typeof log.bbt.temperatureC !== 'number' || !Number.isFinite(log.bbt.temperatureC) ||
          log.bbt.temperatureC < 30 || log.bbt.temperatureC > 42 ||
          !('isDisturbed' in log.bbt) || typeof log.bbt.isDisturbed !== 'boolean') return false;
    } else if (!('bbt' in log)) return false;
    return log.lhTests.every((test: unknown) => Boolean(test && typeof test === 'object' &&
      'id' in test && typeof test.id === 'string' &&
      'testedAt' in test && typeof test.testedAt === 'string' &&
      'result' in test && ['negative', 'low', 'high', 'peak', 'positive'].includes(String(test.result)))) &&
      log.symptoms.every((symptom: unknown) => Boolean(symptom && typeof symptom === 'object' &&
        'code' in symptom && typeof symptom.code === 'string' &&
        'label' in symptom && typeof symptom.label === 'string' &&
        'severity' in symptom && [1, 2, 3].includes(Number(symptom.severity))));
  });
}

function isValidCloudDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}
