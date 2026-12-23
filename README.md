# Lab Hotline (实验热线)

**A hands-free, bilingual (English / Chinese) Voice AI lab partner for STM32 students — built with Twilio ConversationRelay, deterministic register calculators, and instant SMS C-code delivery.**

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/Node.js-%3E%3D18-brightgreen.svg)](https://nodejs.org/)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-0-blue.svg)](package.json)

---

## Why Lab Hotline?

When you are probing an STM32 board with an oscilloscope in one hand and a soldering iron or jumper wire in the other, stopping to hunt through a 1,100-page reference manual for `PSC`, `ARR`, `CCR`, `BRR`, or ADC sampling-cycle formulas breaks your flow.

With **Lab Hotline**, you dial a phone number (or click **Simulate Call** in the browser), ask your question out loud in English or Chinese, hear the exact verified register values in seconds, and immediately receive ready-to-paste STM32 HAL C code via **Twilio SMS** and a mobile-friendly short link (`/s/:id`).

### Key Features

1. **Real-Time Voice via Twilio ConversationRelay (`/voice` + `/ws`)**
   - Natural low-latency speech-to-text & text-to-speech (`<ConversationRelay>`).
   - **Barge-in / Interruption handling**: listens for `interrupt` events, aborts in-flight LLM generation via `AbortController`, and truncates conversation history to `utteranceUntilInterrupt` so the agent knows exactly what the caller heard.
   - **Bilingual EN / 中文**: configured with `language="multi"` (Deepgram + ElevenLabs) and domain-specific STM32 speech recognition `hints`.
   - **DTMF Shortcuts**: press `1` anytime during a call to resend the latest C code link via SMS, or `0` for quick help.
2. **4 Deterministic STM32 Calculator Tools (Zero Number Hallucination)**
   - `calculate_stm32_timer`: 16-bit & 32-bit `PSC` / `ARR` solver + error % + HAL init C code.
   - `calculate_stm32_pwm`: High-resolution `PSC` / `ARR` / `CCR` + actual duty % + resolution bits.
   - `calculate_stm32_uart_baud`: `USARTDIV`, `DIV_Mantissa`, `DIV_Fraction`, `BRR` hex, actual baud, error %, `OVER8` vs `OVER16` comparison, and APB1/APB2 + HSI drift diagnostics.
   - `calculate_stm32_adc`: Total conversion cycles, conversion time (µs), max sampling rate (kSPS), LSB step (mV), and analog voltage ↔ digital code conversion.
   - If parameters are missing or out of hardware range, the tools return structured errors so the agent answers honestly instead of guessing.
3. **Voice-Brief + SMS Code Delivery**
   - Voice responses stay concise (2–4 spoken sentences, key parameters only — never reading raw C syntax aloud).
   - Full STM32 HAL C code is saved to a short link (`/s/:id`) and automatically texted to the caller via Twilio Messages REST API.
4. **Browser Call Simulator & Privacy-First Call Logs**
   - Judges and students without international calling can click **Simulate Call** on `/` (supports both Web Speech API voice + text + quick-test preset buttons) using the **exact same backend orchestrator and tools** as a live Twilio phone call.
   - Call Logs Dashboard records questions, calculated results, code links, and duration with **zero audio recordings** and **masked phone numbers** (`+1***-***-1234`).

---

## Architecture (Text Diagram)

```text
+-------------------+        PSTN Call         +----------------------------------+
|  Student / Judge  | -----------------------> |      Twilio Programmable Voice   |
|  (Phone / Lab)    | <------- SMS Link ------ |   + ConversationRelay (STT/TTS)  |
+-------------------+                          +----------------------------------+
                                                  | POST /voice       ^  | WSS /ws
                                                  | (TwiML)           |  | (setup, prompt,
                                                  v                   |  |  interrupt, dtmf)
+-------------------+      HTTPS / Web UI      +----------------------------------+
|  Browser Judge    | -----------------------> |   Lab Hotline Node.js Server     |
|  (Web Simulator   | <----------------------- |   (Zero External Dependencies)   |
|   + Logs + /s/:id)|   /api/simulate, /s/:id  |                                  |
+-------------------+                          |  +----------------------------+  |
                                               |  | Shared Agent Orchestrator  |  |
                                               |  +----------------------------+  |
                                               |     |                      |     |
                                               |     v                      v     |
                                               |  +----------------+  +--------+  |
                                               |  | OpenAI-Compat  |  | 4 STM32|  |
                                               |  | LLM Client     |  | Calc   |  |
                                               |  | (or Local      |  | Tools  |  |
                                               |  |  Fallback)     |  +--------+  |
                                               |  +----------------+              |
                                               |                  |               |
                                               |                  v               |
                                               |  +----------------------------+  |
                                               |  | Privacy Store (JSON):      |  |
                                               |  | - Masked Call Logs         |  |
                                               |  | - Short-Link Snippets      |  |
                                               |  +----------------------------+  |
                                               +----------------------------------+
```

---

## Quick Start (Local Development)

Requires **Node.js >= 18** (zero `npm install` packages required!).

```bash
# 1. Clone the repository
git clone https://github.com/<your-username>/lab-hotline.git
cd lab-hotline

# 2. Create your local environment file
cp .env.example .env

# 3. Run automated unit + end-to-end tests (including ConversationRelay WebSocket test)
npm test

# 4. Start the server
npm start
```

Open `http://localhost:3000` in your browser and click **Simulate Call**!

> **Zero-Key Mode:** Even if `LLM_API_KEY` is left blank in `.env`, Lab Hotline automatically runs in **Local Deterministic STM32 Engine** mode so all 4 calculators, C code generation, and the call simulator work immediately at $0 cost. Set `LLM_API_KEY` (OpenAI, Groq, DeepSeek, Gemini OpenAI-compat, etc.) for full conversational LLM reasoning + tool calling.

---

## Environment Variables

See `.env.example` for full defaults. Never commit `.env` to Git.

| Variable | Required | Description |
| --- | --- | --- |
| `PORT` | No | HTTP/WS port (default `3000`, set automatically by Render/Fly/Railway) |
| `PUBLIC_BASE_URL` | Prod | Public HTTPS URL (e.g. `https://lab-hotline.onrender.com`) used for `wss://.../ws` and SMS short links |
| `LLM_BASE_URL` | No | OpenAI-compatible base URL (default `https://api.openai.com/v1`) |
| `LLM_API_KEY` | Optional | API key for your LLM provider (leave empty for local deterministic fallback) |
| `LLM_MODEL` | No | Model name (e.g. `gpt-4o-mini`, `llama-3.3-70b-versatile`, `deepseek-chat`) |
| `TWILIO_ACCOUNT_SID` | Prod | Twilio Account SID (for sending SMS code links) |
| `TWILIO_AUTH_TOKEN` | Prod | Twilio Auth Token (for SMS + `X-Twilio-Signature` validation) |
| `TWILIO_PHONE_NUMBER` | Prod | Your Twilio phone number in E.164 format (e.g. `+15551234567`) |
| `TWILIO_VALIDATE_SIGNATURE` | Prod | Set `true` in production to enforce `X-Twilio-Signature` on `/voice` and `/ws` |
| `ENABLE_SMS_DELIVERY` | No | `true` to text C code links on live phone calls |
| `CONVERSATION_LANGUAGE` | No | Default `multi` (automatic EN/ZH detection) |
| `CONVERSATION_STT_PROVIDER` | No | Default `Deepgram` |
| `CONVERSATION_TTS_PROVIDER` | No | Default `ElevenLabs` |

---

## Configuring Your Twilio Phone Number Webhook

1. Deploy the server to a public HTTPS host (see `docs/DEPLOYMENT_CHECKLIST.md` for Render free-tier instructions) or expose localhost with `ngrok http 3000`.
2. In the **Twilio Console**, go to **Phone Numbers -> Manage -> Active numbers** and click your number.
3. Under **Voice Configuration**:
   - **Configure with**: `Webhook, TwiML Bin, Function, Studio Flow, Proxy Service`
   - **A call comes in**: `Webhook`
   - **URL**: `https://<your-domain>/voice`
   - **HTTP Method**: `HTTP POST`
4. Click **Save configuration**.
5. Dial your Twilio phone number and ask: *"72 MHz clock, 1 second timer, what PSC and ARR should I use?"*

---

## Documentation Included

- `docs/DEPLOYMENT_CHECKLIST.md` — Step-by-step zero-cost deployment & Twilio $25 promo code guide (Chinese)
- `docs/TEST_CHECKLIST.md` — Local verification checklist with 3 known STM32 test cases & unverified production items
- `docs/DEVPOST_SUBMISSION.md` — Ready-to-paste English Devpost submission copy
- `docs/YOUTUBE_SCRIPT.md` — 3-minute English YouTube demo script & shot-by-shot storyboard

## License

MIT License — see [LICENSE](LICENSE).
