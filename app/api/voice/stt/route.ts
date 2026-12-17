import { NextRequest, NextResponse } from 'next/server';
import { transcribeAudio } from '@/lib/llm';

export const runtime = 'nodejs';

const MAX_BYTES = 8 * 1024 * 1024;
const LANGUAGES = new Set(['en-IN', 'ta-IN']);

export async function POST(req: NextRequest) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: 'Body must be multipart form data' }, { status: 400 });
  }
  const audio = form.get('audio');
  if (!(audio instanceof File)) {
    return NextResponse.json({ error: "Field 'audio' with an audio clip is required" }, { status: 400 });
  }
  if (audio.size === 0) {
    return NextResponse.json({ error: 'The audio clip is empty' }, { status: 400 });
  }
  if (audio.size > MAX_BYTES) {
    return NextResponse.json({ error: 'The audio clip is larger than 8 MB' }, { status: 400 });
  }
  const language = form.get('language');
  if (typeof language !== 'string' || !LANGUAGES.has(language)) {
    return NextResponse.json({ error: "Field 'language' must be 'en-IN' or 'ta-IN'" }, { status: 400 });
  }
  try {
    const transcript = await transcribeAudio(audio, audio.name || 'clip.webm', language);
    if (!transcript.trim()) {
      return NextResponse.json({ error: 'The clip produced no transcript; try speaking again' }, { status: 422 });
    }
    return NextResponse.json({ transcript, language_code: language });
  } catch (err) {
    const text = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json({ error: text }, { status: 500 });
  }
}
