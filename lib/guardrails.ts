export const ORDER_CAP_INR = 1000;

export type GuardDecision = { allowed: true } | { allowed: false; reason: string };

const FORBIDDEN_TOOL_RE = /payment|pay_now|upi|card|cvv|otp/i;

export function guardToolName(name: string): GuardDecision {
  if (FORBIDDEN_TOOL_RE.test(name)) {
    return { allowed: false, reason: 'Payment tools are never called by this agent. Payment happens in the Swiggy app or on delivery.' };
  }
  return { allowed: true };
}

export function extractTotal(cart: unknown): number | null {
  if (cart == null || typeof cart !== 'object') return null;
  const totalKeyRe = /^(cart_total|net_total|grand_total|total_amount|order_total|total)$/i;
  let found: number | null = null;
  const visit = (node: unknown): void => {
    if (found !== null || node == null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      if (totalKeyRe.test(key) && typeof value === 'number') {
        found = value;
        return;
      }
      if (totalKeyRe.test(key) && typeof value === 'string') {
        const parsed = Number(value.replace(/[^0-9.]/g, ''));
        if (Number.isFinite(parsed)) {
          found = parsed;
          return;
        }
      }
    }
    for (const value of Object.values(node as Record<string, unknown>)) {
      visit(value);
      if (found !== null) return;
    }
  };
  visit(cart);
  return found;
}

export function isOrderTool(name: string): boolean {
  return /place_food_order|place_order/i.test(name);
}

export function isCartMutation(name: string): boolean {
  return /cart/i.test(name);
}
