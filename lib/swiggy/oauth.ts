import { loadAuth, saveAuth, tokenExpired, type SwiggyAuth } from './auth';
import { newRandom, s256Challenge } from '../crypto';

export const MCP_URL = process.env.SWIGGY_MCP_URL || 'https://mcp.swiggy.com/food';

type Metadata = {
  authorization_endpoint?: string;
  token_endpoint?: string;
  registration_endpoint?: string;
};

async function fetchJson(url: string, init?: RequestInit): Promise<Record<string, unknown>> {
  const res = await fetch(url, { ...init, headers: { accept: 'application/json', ...(init?.headers ?? {}) } });
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  return (await res.json()) as Record<string, unknown>;
}

export async function discoverAuthServer(): Promise<string> {
  const mcpOrigin = new URL(MCP_URL).origin;
  try {
    const resource = await fetchJson(`${mcpOrigin}/.well-known/oauth-protected-resource`);
    const servers = resource.authorization_servers;
    if (Array.isArray(servers) && typeof servers[0] === 'string') return servers[0];
  } catch {
    // fall through to treating the MCP origin itself as the authorization server
  }
  return mcpOrigin;
}

export async function discoverMetadata(): Promise<Metadata> {
  const as = await discoverAuthServer();
  try {
    return (await fetchJson(`${as}/.well-known/oauth-authorization-server`)) as Metadata;
  } catch {
    return {
      authorization_endpoint: `${as}/authorize`,
      token_endpoint: `${as}/token`,
      registration_endpoint: `${as}/register`,
    };
  }
}

export function redirectUriFor(origin: string): string {
  if (process.env.SWIGGY_REDIRECT_URI) return process.env.SWIGGY_REDIRECT_URI;
  return `${origin}/api/auth/swiggy/callback`;
}

export async function registerClient(redirectUri: string): Promise<string> {
  if (process.env.SWIGGY_CLIENT_ID) return process.env.SWIGGY_CLIENT_ID;
  const meta = await discoverMetadata();
  if (!meta.registration_endpoint) throw new Error('Authorization server does not support dynamic client registration');
  const payload = {
    client_name: 'voice-swiggy-agent',
    redirect_uris: [redirectUri],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  };
  const registered = await fetchJson(meta.registration_endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const clientId = registered.client_id;
  if (typeof clientId !== 'string') throw new Error('Dynamic client registration returned no client_id');
  return clientId;
}

export async function beginLogin(sessionId: string, origin: string): Promise<string> {
  const redirectUri = redirectUriFor(origin);
  const clientId = await registerClient(redirectUri);
  const meta = await discoverMetadata();
  if (!meta.authorization_endpoint) throw new Error('Authorization server metadata has no authorization_endpoint');
  const verifier = newRandom(48);
  const state = newRandom(24);
  const auth: SwiggyAuth = (await loadAuth(sessionId)) ?? { clientId };
  auth.clientId = clientId;
  auth.pendingState = state;
  auth.pendingVerifier = verifier;
  auth.pendingRedirect = redirectUri;
  await saveAuth(sessionId, auth);
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: 'mcp:tools',
    state,
    code_challenge: s256Challenge(verifier),
    code_challenge_method: 'S256',
  });
  return `${meta.authorization_endpoint}?${params.toString()}`;
}

async function tokenRequest(meta: Metadata, clientId: string, body: URLSearchParams): Promise<SwiggyAuth> {
  body.set('client_id', clientId);
  const res = await fetch(meta.token_endpoint as string, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: body.toString(),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Token endpoint returned ${res.status}: ${text.slice(0, 300)}`);
  }
  return (await res.json()) as SwiggyAuth;
}

export async function exchangeCode(sessionId: string, code: string, state: string): Promise<void> {
  const auth = await loadAuth(sessionId);
  if (!auth?.pendingState || auth.pendingState !== state) {
    throw new Error('State mismatch: the callback does not match a login this app started');
  }
  const meta = await discoverMetadata();
  const tokens = await tokenRequest(meta, auth.clientId, new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: auth.pendingRedirect ?? '',
    code_verifier: auth.pendingVerifier ?? '',
  }));
  const next: SwiggyAuth = {
    clientId: auth.clientId,
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken ?? auth.refreshToken,
    expiresAt: tokens.expiresAt ? Date.now() + Number(tokens.expiresAt) * 1000 : Date.now() + 5 * 24 * 3600 * 1000,
    scope: tokens.scope,
  };
  await saveAuth(sessionId, next);
}

export async function refreshTokens(sessionId: string): Promise<SwiggyAuth | null> {
  const auth = await loadAuth(sessionId);
  if (!auth?.refreshToken) return null;
  try {
    const meta = await discoverMetadata();
    const tokens = await tokenRequest(meta, auth.clientId, new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: auth.refreshToken,
    }));
    const next: SwiggyAuth = {
      clientId: auth.clientId,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken ?? auth.refreshToken,
      expiresAt: tokens.expiresAt ? Date.now() + Number(tokens.expiresAt) * 1000 : Date.now() + 5 * 24 * 3600 * 1000,
      scope: tokens.scope,
    };
    await saveAuth(sessionId, next);
    return next;
  } catch {
    return null;
  }
}

export async function ensureFreshToken(sessionId: string): Promise<SwiggyAuth | null> {
  const auth = await loadAuth(sessionId);
  if (!auth?.accessToken) return null;
  if (!tokenExpired(auth)) return auth;
  return (await refreshTokens(sessionId)) ?? auth;
}
