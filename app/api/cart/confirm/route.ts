import { NextRequest, NextResponse } from 'next/server';
import { loadSession, saveSession, isValidSessionId } from '@/lib/session';
import { cartHash, newToken } from '@/lib/crypto';
import { ORDER_CAP_INR, extractTotal } from '@/lib/guardrails';

export const runtime = 'nodejs';

const CONFIRM_TTL_MS = 5 * 60 * 1000;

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
  const session = await loadSession(sessionId);
  if (!session.lastCart) {
    return NextResponse.json({ error: 'The cart is empty; there is nothing to confirm' }, { status: 400 });
  }
  const total = extractTotal(session.lastCart);
  if (total !== null && total > ORDER_CAP_INR) {
    return NextResponse.json({ error: `The cart total ₹${total} is above the ₹${ORDER_CAP_INR} cap; trim the cart first` }, { status: 400 });
  }
  const token = newToken();
  session.confirm = { token, cartHash: session.cartHash ?? cartHash(session.lastCart), expiresAt: Date.now() + CONFIRM_TTL_MS };
  await saveSession(session);
  return NextResponse.json({ token, expiresAt: session.confirm.expiresAt, cartHash: session.confirm.cartHash });
}
