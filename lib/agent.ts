import { chatComplete, type MistralMessage, type MistralTool } from './llm';
import { systemPrompt } from './prompt';
import { callTool, listTools, type McpTool } from './swiggy/mcp';
import { cartHash } from './crypto';
import {
  ORDER_CAP_INR,
  extractTotal,
  guardToolName,
  isCartMutation,
  isOrderTool,
  type GuardDecision,
} from './guardrails';
import type { SessionRecord } from './session';

export type AgentStep = { tool: string; ok: boolean; summary: string };

export type AgentResult = { reply: string; steps: AgentStep[] };

const MAX_ROUNDS = 8;

function toMistralTool(tool: McpTool): MistralTool {
  const schema = (tool.inputSchema ?? { type: 'object', properties: {} }) as Record<string, unknown>;
  return {
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description ?? '',
      parameters: schema,
    },
  };
}

function guardOrder(session: SessionRecord): GuardDecision {
  const confirm = session.confirm;
  if (!confirm) {
    return { allowed: false, reason: 'Refused: no confirmation on file. Ask the user to tap Confirm in the app after you read the cart back.' };
  }
  if (Date.now() >= confirm.expiresAt) {
    session.confirm = null;
    return { allowed: false, reason: 'Refused: the confirmation expired. Ask the user to tap Confirm again.' };
  }
  if (!session.cartHash || confirm.cartHash !== session.cartHash) {
    session.confirm = null;
    return { allowed: false, reason: 'Refused: the cart changed after the user confirmed. Show the new cart and ask them to tap Confirm again.' };
  }
  const total = extractTotal(session.lastCart);
  if (total === null) {
    return { allowed: false, reason: 'Refused: the cart total could not be verified. Fetch the cart so the total is known.' };
  }
  if (total > ORDER_CAP_INR) {
    return { allowed: false, reason: `Refused: the cart total ₹${total} is above the ₹${ORDER_CAP_INR} cap. Suggest trimming the cart.` };
  }
  return { allowed: true };
}

function observeToolResult(session: SessionRecord, name: string, structured: unknown): string | null {
  if (isCartMutation(name) && structured != null) {
    session.lastCart = structured;
    session.cartHash = cartHash(structured);
    session.confirm = null;
  }
  if (isOrderTool(name) && structured != null) {
    const orderId = findOrderId(structured);
    if (orderId) {
      session.orderId = orderId;
      session.lastCart = null;
      session.cartHash = null;
      session.confirm = null;
    }
  }
  return null;
}

function findOrderId(node: unknown): string | null {
  if (node == null || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findOrderId(item);
      if (found) return found;
    }
    return null;
  }
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (/order_id|orderId/i.test(key) && (typeof value === 'string' || typeof value === 'number')) {
      return String(value);
    }
  }
  for (const value of Object.values(node as Record<string, unknown>)) {
    const found = findOrderId(value);
    if (found) return found;
  }
  return null;
}

function toolResultText(result: { structured?: unknown; text?: string; isError: boolean }): string {
  if (result.structured !== undefined) {
    return JSON.stringify({ ...(result.isError ? { isError: true } : {}), structuredContent: result.structured });
  }
  if (result.text) {
    return JSON.stringify({ ...(result.isError ? { isError: true } : {}), text: result.text });
  }
  return JSON.stringify({ isError: result.isError, text: '' });
}

export async function runAgent(session: SessionRecord, sessionId: string): Promise<AgentResult> {
  const tools = await listTools(sessionId);
  if (!tools.length) {
    throw new Error('Swiggy returned no tools; the Food MCP server may be unavailable');
  }
  const mistralTools = tools.map(toMistralTool);
  const messages: MistralMessage[] = [
    { role: 'system', content: systemPrompt(session.language) },
    ...session.history.map((turn) => ({ role: turn.role, content: turn.content }) as MistralMessage),
  ];
  const steps: AgentStep[] = [];

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const message = await chatComplete(messages, mistralTools);
    if (!message.tool_calls?.length) {
      return { reply: message.content || '', steps };
    }
    messages.push(message);
    for (const call of message.tool_calls) {
      let args: Record<string, unknown> = {};
      try {
        args = call.function.arguments ? (JSON.parse(call.function.arguments) as Record<string, unknown>) : {};
      } catch {
        args = {};
      }
      const nameCheck = guardToolName(call.function.name);
      if (!nameCheck.allowed) {
        steps.push({ tool: call.function.name, ok: false, summary: 'refused by guardrail' });
        messages.push({ role: 'tool', content: JSON.stringify({ refused: nameCheck.reason }), tool_call_id: call.id });
        continue;
      }
      if (isOrderTool(call.function.name)) {
        const decision = guardOrder(session);
        if (!decision.allowed) {
          steps.push({ tool: call.function.name, ok: false, summary: 'refused by guardrail' });
          messages.push({ role: 'tool', content: JSON.stringify({ refused: decision.reason }), tool_call_id: call.id });
          continue;
        }
      }
      const result = await callTool(sessionId, call.function.name, args);
      if (isOrderTool(call.function.name)) {
        session.confirm = null;
      }
      observeToolResult(session, call.function.name, result.structured);
      steps.push({
        tool: call.function.name,
        ok: !result.isError,
        summary: result.text?.slice(0, 160) ?? (result.structured !== undefined ? 'ok (structured)' : 'ok'),
      });
      messages.push({ role: 'tool', content: toolResultText(result), tool_call_id: call.id });
    }
  }
  const last = await chatComplete(messages);
  return { reply: last.content || 'I could not finish that request within the step limit.', steps };
}
