import { createHash, randomBytes } from 'node:crypto';

export function cartHash(cart: unknown): string {
  return createHash('sha256').update(JSON.stringify(cart ?? null)).digest('hex');
}

export function newToken(bytes = 24): string {
  return randomBytes(bytes).toString('base64url');
}

export function newRandom(len = 32): string {
  return randomBytes(len).toString('base64url');
}

export function s256Challenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}
