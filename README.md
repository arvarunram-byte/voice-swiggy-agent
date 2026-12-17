# Voice ordering agent for Swiggy

A single-user, phone-first web app: tap the microphone, speak in English or Tamil, and an AI agent turns that into a real order on Swiggy. It finds a restaurant, reads the menu, fills the cart, reads the total back, and places the order only after you tap confirm. The reply is spoken back in the same language.

**The design rule that shapes everything: the model proposes, the server disposes.** The language model never holds the authority to spend money. It can only ask for a tool call, and the server refuses the one call that matters unless a human has approved that exact cart.

## Stack

| Layer | Choice |
| --- | --- |
| Speech in | Mistral Voxtral (`voxtral-mini-latest`) via `/api/voice/stt` |
| Agent brain | Mistral chat with function calling, up to 8 rounds |
| Commerce | Swiggy Food MCP server, OAuth 2.1 + PKCE, dynamic client registration |
| Speech out | Browser `speechSynthesis` (Mistral has no TTS API) |
| Runtime | Next.js 15 App Router, Node 20+ |
| Storage | JSON files under `.data/` with 0600 permissions; Netlify Blobs when hosted |

## Guardrails (code, not prompt)

1. **No order without a human tap.** `place_food_order` is refused unless the server holds a one-shot token issued by `/api/cart/confirm` after the button press, bound to the hash of the cart the person saw, valid 5 minutes, consumed on use.
2. **Cart cap.** A cart above ₹1000 is refused before the tool is called.
3. **No payment credentials.** Payment tools and any OTP/card/UPI ask are blocked by name and by prompt.
4. **No invented facts.** Dishes, ids, prices, availability come only from tool results; errors are reported, never smoothed over.
5. **No blind retries.** An order failure triggers an active-orders check; the order call is not idempotent.

## Run locally

```bash
npm install
cp .env.example .env.local   # fill in MISTRAL_API_KEY
npm run dev                  # http://localhost:3000
```

`http://localhost` is a secure origin, so the microphone works in Chrome on the same phone (Termux: `npm start` after setup). Connect Swiggy from the banner, complete the phone + OTP consent screen, then speak an order.

## Host on Netlify (no terminal needed)

[![Deploy to Netlify](https://www.netlify.com/img/deploy/button.svg)](https://app.netlify.com/start/deploy?repository=https://github.com/arvarunram-byte/voice-swiggy-agent)

1. Tap the button and sign in to Netlify **with GitHub** (this also grants Netlify read access to the private repo — no tokens anywhere).
2. In **Environment variables**, add `MISTRAL_API_KEY` with your key before the first deploy.
3. Deploy, then open the site URL on the phone: the microphone works (HTTPS is a secure origin) and the Swiggy redirect is derived from the site origin automatically.

Note: a public HTTPS URL places orders only while Swiggy's Builders Club review is pending if the consent screen accepts the dynamically registered redirect; localhost is the guaranteed path until they allowlist your domain.

## API

| Route | Method | Input | Output |
| --- | --- | --- | --- |
| `/api/chat` | POST | sessionId, message (≤600), language, confirmToken? | reply, steps, cart, orderId, or needsAuth |
| `/api/voice/stt` | POST | multipart audio (≤8 MB), language | transcript, language_code |
| `/api/cart/confirm` | POST | sessionId | one-shot token, 5-minute expiry |
| `/api/auth/swiggy/start` | GET | ?session | 302 to Swiggy consent |
| `/api/auth/swiggy/callback` | GET | code, state | 302 back with connected=1 or a readable error |
| `/api/auth/swiggy/status` | GET | ?session | connected, expiry, hasRefreshToken |
| `/api/auth/swiggy/logout` | POST | sessionId | ok |

Validation: sessionId is `A-Za-z0-9{8,64}`; an unauthenticated Swiggy session is not an error — chat returns `needsAuth` so the UI can offer the connect step.

## Status

- Speech, agent loop, guardrails, session storage, UI: built and verified locally.
- Swiggy OAuth: verified up to the consent redirect (real discovery, real dynamic client registration, PKCE persisted); the human consent step needs your Swiggy login.
- Ordering: built, unverified until the first real run on your phone.
