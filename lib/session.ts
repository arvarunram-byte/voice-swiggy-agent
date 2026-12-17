import { kvGet, kvSet, kvDel } from './kv';

export type ChatTurn = { role: 'user' | 'assistant'; content: string };

export type ConfirmRecord = { token: string; cartHash: string; expiresAt: number };

export type SessionRecord = {
  id: string;
  history: ChatTurn[];
  lastCart: unknown | null;
  cartHash: string | null;
  confirm: ConfirmRecord | null;
  addressId: string | null;
  orderId: string | null;
  language: 'en-IN' | 'ta-IN';
};

const SESSION_PREFIX = 'sessions/';
const SESSION_EXT = '.json';
const HISTORY_CAP = 16;

export function isValidSessionId(id: unknown): id is string {
  return typeof id === 'string' && /^[A-Za-z0-9]{8,64}$/.test(id);
}

export function emptySession(id: string): SessionRecord {
  return {
    id,
    history: [],
    lastCart: null,
    cartHash: null,
    confirm: null,
    addressId: null,
    orderId: null,
    language: 'en-IN',
  };
}

export async function loadSession(id: string): Promise<SessionRecord> {
  const raw = await kvGet(SESSION_PREFIX + id + SESSION_EXT);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<SessionRecord>;
      return { ...emptySession(id), ...parsed, id };
    } catch {
      return emptySession(id);
    }
  }
  return emptySession(id);
}

export async function saveSession(session: SessionRecord): Promise<void> {
  session.history = session.history.slice(-HISTORY_CAP);
  await kvSet(SESSION_PREFIX + session.id + SESSION_EXT, JSON.stringify(session));
}

export async function deleteSession(id: string): Promise<void> {
  await kvDel(SESSION_PREFIX + id + SESSION_EXT);
}
