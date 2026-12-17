import { NextRequest, NextResponse } from 'next/server';
import { isValidSessionId } from '@/lib/session';
import { clearAuth } from '@/lib/swiggy/auth';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  let body: { sessionId?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Body must be JSON' }, { status: 400 });
  }
  const { sessionId } = body;
  if (!isValidSessionId(sessionId)) {
    return NextResponse.json({ error: 'sessionId must be 8-64 letters or digits' }, { status: 400 });
  }
  await clearAuth(sessionId);
  return NextResponse.json({ ok: true });
}
