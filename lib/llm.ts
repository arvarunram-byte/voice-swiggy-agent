const BASE = 'https://api.mistral.ai/v1';

export type MistralToolCall = {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
};

export type MistralMessage = {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_calls?: MistralToolCall[];
  tool_call_id?: string;
};

export type MistralTool = {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

function apiKey(): string {
  const key = process.env.MISTRAL_API_KEY;
  if (!key) throw new Error('MISTRAL_API_KEY is not set');
  return key;
}

export async function chatComplete(
  messages: MistralMessage[],
  tools?: MistralTool[],
): Promise<MistralMessage> {
  const model = process.env.MISTRAL_MODEL || 'mistral-medium-latest';
  const res = await fetch(`${BASE}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey()}`,
    },
    body: JSON.stringify({ model, messages, ...(tools?.length ? { tools, tool_choice: 'auto' } : {}) }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Mistral chat API returned ${res.status}: ${text.slice(0, 300)}`);
  }
  const data = (await res.json()) as { choices?: Array<{ message?: MistralMessage }> };
  const message = data.choices?.[0]?.message;
  if (!message) throw new Error('Mistral chat API returned no message');
  return message;
}

export async function transcribeAudio(file: Blob, filename: string, language?: string): Promise<string> {
  const form = new FormData();
  form.append('file', file, filename);
  form.append('model', process.env.MISTRAL_STT_MODEL || 'voxtral-mini-latest');
  if (language) form.append('language', language.split('-')[0]);
  const res = await fetch(`${BASE}/audio/transcriptions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${apiKey()}` },
    body: form,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Mistral transcription API returned ${res.status}: ${text.slice(0, 300)}`);
  }
  const data = (await res.json()) as { text?: string };
  return data.text ?? '';
}
