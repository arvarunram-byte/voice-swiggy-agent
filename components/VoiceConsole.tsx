'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

type Step = { tool: string; ok: boolean; summary: string };

type Turn = { who: 'user' | 'agent'; text: string; steps?: Step[] };

type ChatResponse = {
  needsAuth?: boolean;
  reply?: string;
  steps?: Step[];
  cart?: unknown;
  orderId?: string | null;
  error?: string;
};

function makeSessionId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

const VOICE_LANG: Record<string, string> = { 'en-IN': 'en-IN', 'ta-IN': 'ta-IN' };

export default function VoiceConsole() {
  const [sessionId] = useState(makeSessionId);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [language, setLanguage] = useState<'en-IN' | 'ta-IN'>('en-IN');
  const [voiceOn, setVoiceOn] = useState(true);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [cart, setCart] = useState<unknown>(null);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmNote, setConfirmNote] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const stopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('connected') === '1') setConfirmNote('Swiggy connected.');
    if (params.get('swiggy') === 'error') setError(params.get('message') ?? 'Swiggy login failed.');
    fetch(`/api/auth/swiggy/status?session=${sessionId}`)
      .then((res) => res.json())
      .then((data) => setConnected(Boolean(data.connected)))
      .catch(() => setConnected(false));
  }, [sessionId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns, cart, orderId]);

  const speak = useCallback(
    (text: string) => {
      if (!voiceOn || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = VOICE_LANG[language] ?? 'en-IN';
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utterance);
    },
    [voiceOn, language],
  );

  const send = useCallback(
    async (text: string, confirmToken?: string) => {
      const trimmed = text.trim();
      if (!trimmed || busy) return;
      setError(null);
      setBusy(true);
      setTurns((prev) => [...prev, { who: 'user', text: trimmed }]);
      setInput('');
      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sessionId, message: trimmed, language, confirmToken }),
        });
        const data = (await res.json()) as ChatResponse;
        if (data.needsAuth) {
          setConnected(false);
          setTurns((prev) => [...prev, { who: 'agent', text: 'Connect Swiggy first, then ask me again.' }]);
        } else if (data.error) {
          setError(data.error);
        } else if (data.reply !== undefined) {
          setTurns((prev) => [...prev, { who: 'agent', text: data.reply ?? '', steps: data.steps }]);
          setCart(data.cart ?? null);
          setOrderId(data.orderId ?? null);
          speak(data.reply ?? '');
        }
      } catch {
        setError('The request failed; check that the server is running.');
      } finally {
        setBusy(false);
      }
    },
    [busy, sessionId, language, speak],
  );

  const confirm = useCallback(async () => {
    setError(null);
    setConfirmNote(null);
    try {
      const res = await fetch('/api/cart/confirm', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (data.error || !data.token) {
        setError(data.error ?? 'Could not issue a confirmation.');
        return;
      }
      await send('Place this order now.', data.token);
    } catch {
      setError('The confirm request failed.');
    }
  }, [sessionId, send]);

  const startRecording = useCallback(async () => {
    setError(null);
    if (!('mediaDevices' in navigator) || !('MediaRecorder' in window)) {
      setError('This browser cannot record audio; use Chrome on the phone.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        setRecording(false);
        if (blob.size === 0) {
          setError('The clip was empty; try again.');
          return;
        }
        setBusy(true);
        try {
          const form = new FormData();
          form.append('audio', blob, 'clip.webm');
          form.append('language', language);
          const res = await fetch('/api/voice/stt', { method: 'POST', body: form });
          const data = (await res.json()) as { transcript?: string; error?: string };
          if (data.error || !data.transcript) {
            setError(data.error ?? 'Transcription failed.');
            return;
          }
          await send(data.transcript);
        } catch {
          setError('Sending the clip failed.');
        } finally {
          setBusy(false);
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      stopTimerRef.current = setTimeout(() => {
        if (recorder.state === 'recording') recorder.stop();
      }, 15000);
    } catch {
      setError('Microphone access was denied.');
    }
  }, [language, send]);

  const stopRecording = useCallback(() => {
    if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
  }, []);

  const cartEmpty = cart == null || (typeof cart === 'object' && Object.keys(cart as object).length === 0);

  return (
    <main>
      <h1>Voice ordering for Swiggy</h1>
      <p className="sub">Speak an order, check the cart it reads back, tap confirm. Nothing is ordered until you tap confirm.</p>

      {connected === false && (
        <div className="banner">
          Swiggy is not connected.{' '}
          <a href={`/api/auth/swiggy/start?session=${sessionId}`}>Connect Swiggy</a>
        </div>
      )}
      {connected && <div className="banner connected">Swiggy connected.</div>}

      <div className="controls">
        <select value={language} onChange={(e) => setLanguage(e.target.value as 'en-IN' | 'ta-IN')} aria-label="Language">
          <option value="en-IN">English</option>
          <option value="ta-IN">தமிழ்</option>
        </select>
        <button className="small" onClick={() => setVoiceOn((v) => !v)}>
          {voiceOn ? '🔊 Voice on' : '🔇 Voice off'}
        </button>
      </div>

      <div className="microw">
        <button
          className={`mic${recording ? ' recording' : ''}`}
          onClick={recording ? stopRecording : startRecording}
          disabled={busy}
          aria-label={recording ? 'Stop recording' : 'Start recording'}
        >
          {recording ? '■' : '🎙'}
        </button>
        <input
          className="textin"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') send(input);
          }}
          placeholder={recording ? 'Listening… (15 s max)' : 'Or type your order'}
          disabled={busy || recording}
        />
        <button className="send" onClick={() => send(input)} disabled={busy || recording || !input.trim()}>
          Send
        </button>
      </div>

      {error && (
        <div className="card">
          <p className="error" role="alert">{error}</p>
        </div>
      )}
      {confirmNote && (
        <div className="card">
          <p className="notice">{confirmNote}</p>
        </div>
      )}

      {turns.map((turn, index) => (
        <div className={`bubble ${turn.who}`} key={index}>
          <div className="who">{turn.who === 'user' ? 'You' : 'Agent'}</div>
          <div className="what">{turn.text}</div>
          {turn.steps && turn.steps.length > 0 && (
            <div className="trace">
              {turn.steps.map((step, i) => (
                <span key={i} className={step.ok ? '' : 'bad'}>
                  {step.ok ? '✓' : '✗'} {step.tool} — {step.summary}
                </span>
              ))}
            </div>
          )}
        </div>
      ))}

      {!cartEmpty && (
        <div className="card">
          <h2>Cart</h2>
          <pre className="cart">{JSON.stringify(cart, null, 2)}</pre>
          <div className="confirmrow">
            <button className="confirm" onClick={confirm} disabled={busy}>
              Confirm order
            </button>
          </div>
          <p className="notice">Tapping confirm issues a one-shot approval for this exact cart, valid 5 minutes.</p>
        </div>
      )}

      {orderId && (
        <div className="card">
          <h2>Order placed</h2>
          <p className="orderid">Order id: {orderId}</p>
        </div>
      )}

      <p className="footnote">
        The agent can only propose. Orders are placed by the server, only after you tap confirm, only for carts up to ₹1000.
      </p>
      <div ref={bottomRef} />
    </main>
  );
}
