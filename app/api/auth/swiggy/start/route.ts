import { NextRequest, NextResponse } from 'next/server';
import { isValidSessionId } from '@/lib/session';
import { beginLogin } from '@/lib/swiggy/oauth';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const sessionId = req.nextUrl.searchParams.get('session');
  if (!isValidSessionId(sessionId)) {
    return NextResponse.json({ error: 'Missing or invalid session parameter' }, { status: 400 });
  }
  try {
    const authorizeUrl = await beginLogin(sessionId, req.nextUrl.origin);
    return NextResponse.redirect(authorizeUrl, 302);
  } catch (err) {
    const text = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json({ error: `Could not start Swiggy login: ${text}` }, { status: 502 });
  }
}
