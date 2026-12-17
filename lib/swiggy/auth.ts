import { kvGet, kvSet, kvDel } from '../kv';

export type SwiggyAuth = {
  clientId: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  scope?: string;
  pendingState?: string;
  pendingVerifier?: string;
  pendingRedirect?: string;
};

const AUTH_PREFIX = 'tokens/';
const AUTH_EXT = '.json';

export async function loadAuth(sessionId: string): Promise<SwiggyAuth | null> {
  const raw = await kvGet(AUTH_PREFIX + sessionId + AUTH_EXT);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SwiggyAuth;
  } catch {
    return null;
  }
}

export async function saveAuth(sessionId: string, auth: SwiggyAuth): Promise<void> {
  await kvSet(AUTH_PREFIX + sessionId + AUTH_EXT, JSON.stringify(auth));
}

export async function clearAuth(sessionId: string): Promise<void> {
  await kvDel(AUTH_PREFIX + sessionId + AUTH_EXT);
}

export function hasAccessToken(auth: SwiggyAuth | null): boolean {
  return Boolean(auth?.accessToken);
}

export const REFRESH_MARGIN_MS = 60_000;

export function tokenExpired(auth: SwiggyAuth): boolean {
  if (!auth.expiresAt) return true;
  return Date.now() >= auth.expiresAt - REFRESH_MARGIN_MS;
}
