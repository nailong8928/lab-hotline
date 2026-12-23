# Lab Hotline — 3-Minute YouTube Demo Script & Storyboard (English)

> **Devpost Video Rules & Tips (Verified):**
> - **Duration:** Strictly under 3:00 (target **2:35 – 2:45** so judges see everything comfortably).
> - **First 10–15 seconds:** Jump straight into a **live phone call working** — no long intro slides or loading screens!
> - **Audio:** Clear mic, phone on speakerphone near mic (or split-screen phone + browser), zero copyrighted background music.
> - **Visibility:** Upload as **Public** on YouTube.

---

## Shot-by-Shot Storyboard & Spoken Script

### [0:00 – 0:20] Hook: Live Phone Call Immediately!
- **Visual:** Split screen — left: real smartphone dialing the Twilio number on speakerphone next to an STM32 board/breadboard; right: Lab Hotline web dashboard live.
- **Action:** Phone connects; Twilio ConversationRelay plays welcome greeting.
- **Caller (You, live on phone):** *"Hi! I'm on a 72 megahertz STM32 timer and I need a 1 second interrupt. What PSC and ARR should I set?"*
- **Lab Hotline (Live Voice AI):** *"For a 1000 millisecond timer at 72 MHz, set PSC to 7199 and ARR to 9999, giving a 10 kHz counter clock with 0 percent error. Your STM32 HAL C code link is ready."*
- **Visual:** SMS notification pops up on the phone screen; tap the `/s/:id` link to show the clean STM32 HAL C code (`Prescaler = 7199`, `Period = 9999`).

---

### [0:20 – 0:50] Live Barge-In + Bilingual Chinese/English + Engineering Diagnostics
- **Visual:** Stay on the SAME live phone call!
- **Caller (You, interrupting mid-sentence / switching to Chinese or English):**
  - *"Wait—quick follow-up! 串口 115200 波特率在 8 兆 HSI 时钟下误差大怎么办？"* (or in English: *"Wait—what if my 115200 UART baud rate has high error on an 8 megahertz HSI clock?"*)
- **Lab Hotline (Live Voice AI — immediately stops previous audio on barge-in and answers in the caller's language):**
  - Speaks exact `BRR = 0x0045`, actual baud `115942 bps`, `+0.64%` divider error, and advises switching from internal HSI (±1% drift) to an external HSE crystal and checking APB1 vs APB2 clock division.
- **Voiceover (Narrator, brief overlay):** *"Notice two things: instant barge-in powered by Twilio ConversationRelay, and zero hallucinated math—every number comes from a deterministic STM32 calculator tool."*
- **Action:** Hang up the phone call.

---

### [0:50 – 1:25] The Problem & Why Voice + SMS
- **Visual:** Quick cut showing the Lab Hotline web page (`/`), highlighting the 4 calculator cards (TIM Timer, PWM, UART Baud Rate, SAR ADC).
- **Voiceover:**
  *"I'm a sophomore Electronic Information Engineering student. In the hardware lab, your hands are busy holding oscilloscope probes and jumper wires. Stopping to dig through a 1,100-page STM32 reference manual—or getting off-by-one register math from a generic chatbot—breaks your workflow.*
  *Lab Hotline solves this with a multimodal handoff: Twilio ConversationRelay gives you fast, hands-free spoken registers, while Twilio SMS delivers the full, copy-ready C code to your phone via a short link."*

---

### [1:25 – 2:00] Browser Call Simulator & Privacy-First Call Logs
- **Visual:** Screen recording of the Lab Hotline web app (`/`):
  1. Click **Simulate Call** -> click the preset chip **"PWM 20kHz 25%"** -> watch the transcript reply (`PSC=0, ARR=3599, CCR=900, 11.81-bit resolution`) and the C code panel populate live.
  2. Click **Open /s/:id** and click **Copy C**.
  3. Scroll down to **Call Logs Dashboard**: point out both the real **Twilio Phone** call (caller masked as `+1***-***-XXXX`) and the **Web Sim** call, with duration, calculated registers, and code links.
- **Voiceover:**
  *"For judges testing without dialing internationally, the browser Call Simulator runs the exact same backend orchestrator and calculator tools—complete with Web Speech API voice and a barge-in button. And in the Call Logs Dashboard, every session's questions, verified results, and durations are logged with zero audio recordings and masked phone numbers."*

---

### [2:00 – 2:30] Architecture Under the Hood
- **Visual:** Show the architecture diagram in `README.md` + quick flash of `src/server.js` (`/voice` TwiML `<ConversationRelay>` + `/ws` WebSocket handler) and `src/calculators/timer.js`.
- **Voiceover:**
  *"Under the hood, Lab Hotline is a lightweight, zero-dependency Node.js server. Incoming calls hit `/voice` to launch Twilio ConversationRelay over WebSockets with `language="multi"`, `interruptible="any"`, and STM32 speech hints. On `/ws`, our orchestrator connects any OpenAI-compatible LLM to four deterministic STM32 calculator tools, aborts in-flight turns on `interrupt` events using `utteranceUntilInterrupt`, and sends code links through the Twilio Messages API."*

---

### [2:30 – 2:45] Closing & Call to Action
- **Visual:** Final card showing:
  - **Lab Hotline**
  - Dial-in Phone Number: `[YOUR_TWILIO_PHONE_NUMBER]`
  - Live Web Simulator: `[YOUR_DEPLOYED_URL]`
  - Open Source (MIT): `[YOUR_GITHUB_REPO_URL]`
- **Voiceover:**
  *"Lab Hotline is open source under the MIT License and ready to test right now—dial the number on screen or try the browser simulator. Thanks for watching!"*
