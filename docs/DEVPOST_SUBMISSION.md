# Devpost Submission Copy — Lab Hotline

> Ready to copy-paste into the Devpost submission form (`https://twilio.devpost.com/`). Replace bracketed fields like `[YOUR_TWILIO_PHONE_NUMBER]` and `[YOUR_DEPLOYED_URL]` after deployment.

---

## Project Name
**Lab Hotline**

## Tagline (One-line Pitch)
A hands-free, bilingual Voice AI lab partner for STM32 students — dial in, get exact hardware register math in seconds, and receive ready-to-paste C code via SMS.

## Track
**Track 1: The Voice AI Agent**

## Testing Access & Phone Number
- **Dial-in Phone Number:** `[YOUR_TWILIO_PHONE_NUMBER]` (ask in English or Chinese!)
- **Live Web Demo & Browser Call Simulator (no international call needed):** `[YOUR_DEPLOYED_URL]`
- **Public Repository (MIT License):** `[YOUR_GITHUB_REPO_URL]`

---

## Inspiration
As a sophomore Electronic Information Engineering student working on STM32 labs, I constantly run into the same frustrating bottleneck: one hand is holding an oscilloscope probe on a pin, the other is holding a jumper wire, and I suddenly need to verify a Timer prescaler (`PSC`) and auto-reload (`ARR`), a 20 kHz PWM compare value (`CCR`), or why my 115200 UART is printing garbled characters.

Putting down my probes to dig through a 1,100-page STM32 reference manual or type formulas into a calculator breaks focus—and worse, asking a generic chatbot often produces plausible-looking but subtly wrong register math (off-by-one `PSC+1` errors or impossible 16-bit overflows). I wanted a real phone hotline in the lab that I could call hands-free on speakerphone, interrupt naturally, trust 100% on the math, and have the verified C initialization code waiting on my screen via SMS.

## What it does
**Lab Hotline** is a real-time, bilingual (English & Chinese) Voice AI engineering assistant powered by **Twilio ConversationRelay**:

- **Real-time Voice with Barge-in:** Call the hotline and speak naturally in English or Chinese (e.g., *"72 MHz clock, 1 second timer, what PSC and ARR should I use?"* or *"72兆主频，定时1秒，PSC和ARR怎么设？"*). You can interrupt the agent mid-sentence at any time.
- **Tool-First, Zero-Hallucination Math:** Instead of letting an LLM guess register numbers, the agent calls four deterministic STM32 calculator tools before speaking:
  1. **Timer Calculator:** Finds exact or lowest-error 16-bit/32-bit `PSC` and `ARR` values and flags out-of-range intervals honestly.
  2. **PWM Calculator:** Maximizes duty-cycle resolution and outputs `PSC`, `ARR`, `CCR`, actual frequency, and bit resolution.
  3. **UART/USART Baud Rate Diagnostics:** Computes `USARTDIV`, `DIV_Mantissa`, `DIV_Fraction`, `BRR` hex, percentage error, `OVER8` vs `OVER16` comparison, and checks common pitfalls like APB1/APB2 clock mismatches and HSI RC oscillator drift.
  4. **SAR ADC Calculator:** Computes total conversion cycles, conversion time (µs), max sampling rate (kSPS), LSB step (mV), and converts between analog voltage and digital ADC codes.
- **Voice-Brief, SMS-Complete:** Over the phone, the agent speaks only the concise key registers (2–4 sentences — never reading raw C braces or semicolons aloud) while automatically texting a short link (`/s/:id`) via **Twilio SMS** containing the full, copy-ready STM32 HAL C code. Callers can also press `1` (DTMF) anytime to resend the latest link.
- **Browser Call Simulator & Privacy-First Call Logs:** Anyone (including judges outside the US) can test the exact same agent, tools, and snippet generator directly in the browser using text or Web Speech API voice, and inspect the Call Logs Dashboard—where **zero audio recordings** are stored and all phone numbers are automatically masked (`+1***-***-1234`).

## How we built it
- **Twilio Voice Stack:** Built on **Twilio ConversationRelay** (`<Connect><ConversationRelay>`), using `language="multi"`, `interruptible="any"`, `ignoreBackchannel="true"`, and custom STM32 speech-recognition `hints`. The WebSocket server (`/ws`) handles `setup`, `prompt`, `interrupt`, and `dtmf` events, streaming sentence-sized `text` tokens back to Twilio for low-latency TTS.
- **Zero-Dependency Node.js Backend:** Implemented in pure Node.js (`>= 18`) with a custom RFC 6455 WebSocket server, HMAC-SHA1 `X-Twilio-Signature` validation, and native `fetch` integrations for both **Twilio Messages REST API** (SMS) and any **OpenAI-compatible LLM API** (`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`), plus a deterministic local fallback engine so the calculators stay reliable even if an external LLM API is unavailable.
- **Interruption-Aware Orchestrator:** When Twilio sends an `interrupt` event, our orchestrator immediately aborts any in-flight LLM call via `AbortController` and truncates the last assistant turn to `utteranceUntilInterrupt` so the LLM's memory matches what the caller actually heard.
- **Frontend & Deployment:** Lightweight vanilla HTML/CSS/JS web demo, call simulator, `/s/:id` mobile snippet viewer, and masked JSON call logs, packaged with `render.yaml` and `Dockerfile` to run within free-tier hosting limits.

## Challenges we ran into
- **Preventing LLM Math Hallucinations over Voice:** Early prompts occasionally dropped the `-1` offset on `PSC` and `ARR` (returning `7200` and `10000` instead of `7199` and `9999`). Moving all math into strict deterministic tool schemas with explicit range validation eliminated off-by-one errors completely.
- **Designing for Spoken Engineering Clarity:** Reading C code or long register tables over a phone call is painful. Splitting delivery into a concise spoken summary on ConversationRelay plus an instant SMS short link (`/s/:id`) made the call feel genuinely natural and useful at the bench.
- **Handling Barge-In Cleanly:** Keeping conversation state synchronized when a caller interrupts mid-explanation required tracking active `AbortController` instances per `CallSid` and trimming history using Twilio's `utteranceUntilInterrupt` payload.

## Accomplishments that we're proud of
- **Zero-hallucination embedded math** verified by automated unit and end-to-end WebSocket tests (`npm test`).
- **True parity between phone and browser:** Both Twilio ConversationRelay calls and the browser Call Simulator run through the exact same orchestrator, tools, and snippet store.
- **Privacy by design:** Caller phone numbers live only in RAM during an active call for SMS delivery and are masked immediately before writing to the call log, with zero audio stored.

## What we learned
- Voice UX is completely different from chat UX: latency, turn-taking, short spoken chunks, and graceful interruption handling matter far more than long answers.
- Pairing Twilio ConversationRelay (voice) with Twilio SMS (code handoff) solves a real multimodal gap—voice is great for hands-free Q&A, while SMS + a mobile web link is unbeatable for copying C code.

## What's next for Lab Hotline
- Add support for **STM32F4 / H7 / G4** clock tree presets and **SPI / I2C** timing register calculators.
- Add an **outbound call trigger** from the web UI so judges can enter their number and receive a live demo call in one click.
- Integrate **STM32CubeMX `.ioc` snippet export** so students can import generated peripheral configs directly into their IDE.
