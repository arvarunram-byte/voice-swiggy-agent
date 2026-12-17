import { NextRequest, NextResponse } from 'next/server';
import { loadSession, saveSession, isValidSessionId } from '@/lib/session';
import { loadAuth } from '@/lib/swiggy/auth';
import { runAgent } from '@/lib/agent';
import { McpUnavailableError } from '@/lib/swiggy/mcp';

export const runtime = 'nodejs';

const LANGUAGES = new Set(['en-IN', 'ta-IN']);

export async function POST(req: NextRequest) {
  let body: { sessionId?: unknown; message?: unknown; language?: unknown; confirmToken?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Body must be JSON' }, { status: 400 });
  }
  const { sessionId, message, language, confirmToken } = body;
  if (!isValidSessionId(sessionId)) {
    return NextResponse.json({ error: 'sessionId must be 8-64 letters or digits' }, { status: 400 });
  }
  if (typeof message !== 'string' || message.trim().length === 0 || message.length > 600) {
    return NextResponse.json({ error: 'message must be 1-600 characters' }, { status: 400 });
  }
  if (language !== 'en-IN' && language !== 'ta-IN') {
    return NextResponse.json({ error: "language must be 'en-IN' or 'ta-IN'" }, { status: 400 });
  }

  const session = await loadSession(sessionId);
  const auth = await loadAuth(sessionId);
  if (!auth?.accessToken) {
    return NextResponse.json({ needsAuth: true });
  }
  if (typeof confirmToken === 'string' && confirmToken) {
    if (!session.confirm || session.confirm.token !== confirmToken) {
      return NextResponse.json({ error: 'This confirm token does not match the pending confirmation' }, { status: 400 });
    }
    if (Date.now() >= session.confirm.expiresAt) {
      session.confirm = null;
      await saveSession(session);
      return NextResponse.json({ error: 'The confirmation expired; review the cart and confirm again' }, { status: 400 });
    }
  }

  session.language = language;
  session.history.push({ role: 'user', content: message.trim() });

  try {
    const { reply, steps } = await runAgent(session, sessionId);
    session.history.push({ role: 'assistant', content: reply });
    await saveSession(session);
    return NextResponse.json({
      needsAuth: false,
      reply,
      steps,
      cart: session.lastCart,
      orderId: session.orderId,
    });
  } catch (err) {
    if (err instanceof McpUnavailableError) {
      await saveSession(session);
      return NextResponse.json({ error: err.message }, { status: 502 });
    }
    const text = err instanceof Error ? err.message : 'Unknown error';
    await saveSession(session);
    return NextResponse.json({ error: `Agent failed: ${text}` }, { status: 500 });
  }
}
