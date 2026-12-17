import { NextRequest, NextResponse } from 'next/server';
import { isValidSessionId } from '@/lib/session';
import { exchangeCode } from '@/lib/swiggy/oauth';

export const runtime = 'nodejs';

function backTo(origin: string, params: Record<string, string>): NextResponse {
  const url = new URL('/', origin);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return NextResponse.redirect(url.toString(), 302);
}

export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;
  const code = req.nextUrl.searchParams.get('code');
  const state = req.nextUrl.searchParams.get('state');
  const error = req.nextUrl.searchParams.get('error');

  if (error) {
    return backTo(origin, { swiggy: 'error', message: `Swiggy refused the login: ${error}` });
  }
  if (!code || !state) {
    return backTo(origin, { swiggy: 'error', message: 'The callback from Swiggy had no code or state' });
  }
  const sessionId = state.split(':')[0];
  if (!isValidSessionId(sessionId)) {
    return backTo(origin, { swiggy: 'error', message: 'The callback state does not match any session' });
  }
  try {
    await exchangeCode(sessionId, code, state);
    return backTo(origin, { connected: '1' });
  } catch (err) {
    const text = err instanceof Error ? err.message : 'Unknown error';
    return backTo(origin, { swiggy: 'error', message: text });
  }
}
