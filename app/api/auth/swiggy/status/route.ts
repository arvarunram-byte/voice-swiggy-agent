import { NextRequest, NextResponse } from 'next/server';
import { isValidSessionId } from '@/lib/session';
import { loadAuth } from '@/lib/swiggy/auth';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const sessionId = req.nextUrl.searchParams.get('session');
  if (!isValidSessionId(sessionId)) {
    return NextResponse.json({ error: 'Missing or invalid session parameter' }, { status: 400 });
  }
  const auth = await loadAuth(sessionId);
  return NextResponse.json({
    connected: Boolean(auth?.accessToken),
    expiresAt: auth?.expiresAt ?? null,
    hasRefreshToken: Boolean(auth?.refreshToken),
  });
}
