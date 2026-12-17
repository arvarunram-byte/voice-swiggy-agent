import { ensureFreshToken, refreshTokens, MCP_URL } from './oauth';
import { loadAuth, type SwiggyAuth } from './auth';

export type McpTool = {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
};

export type McpToolResult = {
  structured?: unknown;
  text?: string;
  isError: boolean;
};

export class McpUnavailableError extends Error {}

let rpcId = 1;

function parseResponse(raw: string, contentType: string, id: number): Record<string, unknown> {
  if (contentType.includes('text/event-stream')) {
    for (const line of raw.split('\n')) {
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload) continue;
      try {
        const parsed = JSON.parse(payload) as Record<string, unknown>;
        if (parsed.id === id) return parsed;
      } catch {
        continue;
      }
    }
    throw new McpUnavailableError('MCP stream ended without a response for the request');
  }
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  if (parsed.id !== id) throw new McpUnavailableError('MCP response id mismatch');
  return parsed;
}

async function rpc(auth: SwiggyAuth, method: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const id = rpcId++;
  let res: Response;
  try {
    res = await fetch(MCP_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: `Bearer ${auth.accessToken}`,
        'mcp-protocol-version': '2025-06-18',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    });
  } catch (err) {
    throw new McpUnavailableError(`Swiggy MCP server unreachable: ${(err as Error).message}`);
  }
  const contentType = res.headers.get('content-type') ?? 'application/json';
  const raw = await res.text();
  if (!res.ok) throw new McpUnavailableError(`Swiggy MCP returned ${res.status}: ${raw.slice(0, 300)}`);
  return parseResponse(raw, contentType, id);
}

async function rpcForSession(sessionId: string, method: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const auth = await ensureFreshToken(sessionId);
  if (!auth?.accessToken) throw new McpUnavailableError('Swiggy is not connected for this session');
  const id = rpcId++;
  let res: Response;
  try {
    res = await fetch(MCP_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: `Bearer ${auth.accessToken}`,
        'mcp-protocol-version': '2025-06-18',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    });
  } catch (err) {
    throw new McpUnavailableError(`Swiggy MCP server unreachable: ${(err as Error).message}`);
  }
  if (res.status === 401) {
    const refreshed = await refreshTokens(sessionId);
    if (!refreshed?.accessToken) throw new McpUnavailableError('Swiggy token expired and refresh failed; reconnect Swiggy');
    return rpc(refreshed, method, params);
  }
  const contentType = res.headers.get('content-type') ?? 'application/json';
  const raw = await res.text();
  if (!res.ok) throw new McpUnavailableError(`Swiggy MCP returned ${res.status}: ${raw.slice(0, 300)}`);
  return parseResponse(raw, contentType, id);
}

export async function listTools(sessionId: string): Promise<McpTool[]> {
  const init = await rpcForSession(sessionId, 'initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'voice-swiggy-agent', version: '0.1.0' },
  });
  const serverCapabilities = init.result as Record<string, unknown> | undefined;
  if (!serverCapabilities) throw new McpUnavailableError('MCP initialize returned no result');
  const listed = await rpcForSession(sessionId, 'tools/list', {});
  const result = listed.result as { tools?: McpTool[] } | undefined;
  return result?.tools ?? [];
}

export async function callTool(sessionId: string, name: string, args: Record<string, unknown>): Promise<McpToolResult> {
  const response = await rpcForSession(sessionId, 'tools/call', { name, arguments: args });
  const result = response.result as
    | { structuredContent?: unknown; isError?: boolean; content?: Array<{ type: string; text?: string }> }
    | undefined;
  const text = (result?.content ?? [])
    .map((part) => (typeof part.text === 'string' ? part.text : ''))
    .filter(Boolean)
    .join('\n');
  return {
    structured: result?.structuredContent,
    text: text || undefined,
    isError: Boolean(result?.isError),
  };
}

export async function swiggyConnected(sessionId: string): Promise<boolean> {
  const auth = await loadAuth(sessionId);
  return Boolean(auth?.accessToken);
}
