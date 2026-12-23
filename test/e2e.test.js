'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');

const { createApp } = require('../src/server');
const { computeTwilioSignature } = require('../src/lib/twilioAuth');

function makeTempConfig() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-hotline-test-'));
  return {
    port: 0,
    publicBaseUrl: 'http://localhost:0',
    dataDir: tmpDir,
    llm: { baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o-mini', temperature: 0.2, timeoutMs: 5000 },
    twilio: { accountSid: '', authToken: 'test_auth_token_123', phoneNumber: '+15550001234', validateSignature: false, enableSmsDelivery: false },
    voice: { language: 'multi', sttProvider: 'Deepgram', ttsProvider: 'ElevenLabs', ttsVoice: '' },
  };
}

function connectTestWs(port, wsPath = '/ws') {
  return new Promise((resolve, reject) => {
    const key = crypto.randomBytes(16).toString('base64');
    const socket = net.connect(port, '127.0.0.1', () => {
      socket.write(
        [
          `GET ${wsPath} HTTP/1.1`,
          `Host: 127.0.0.1:${port}`,
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Key: ${key}`,
          'Sec-WebSocket-Version: 13',
          '\r\n',
        ].join('\r\n')
      );
    });

    let upgraded = false;
    let buf = Buffer.alloc(0);
    const messages = [];
    const waiters = [];

    function dispatch(text) {
      if (waiters.length > 0) {
        waiters.shift()(text);
      } else {
        messages.push(text);
      }
    }

    function sendMaskedJson(obj) {
      const payload = Buffer.from(JSON.stringify(obj), 'utf8');
      const mask = crypto.randomBytes(4);
      const masked = Buffer.alloc(payload.length);
      for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i & 3];
      let header;
      if (payload.length < 126) {
        header = Buffer.from([0x81, 0x80 | payload.length]);
      } else {
        header = Buffer.alloc(4);
        header[0] = 0x81;
        header[1] = 0x80 | 126;
        header.writeUInt16BE(payload.length, 2);
      }
      socket.write(Buffer.concat([header, mask, masked]));
    }

    function nextMessage(timeoutMs = 3000) {
      if (messages.length > 0) return Promise.resolve(JSON.parse(messages.shift()));
      return new Promise((res, rej) => {
        const t = setTimeout(() => rej(new Error('WS receive timeout')), timeoutMs);
        waiters.push((txt) => {
          clearTimeout(t);
          res(JSON.parse(txt));
        });
      });
    }

    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (!upgraded) {
        const idx = buf.indexOf('\r\n\r\n');
        if (idx === -1) return;
        const headerStr = buf.subarray(0, idx).toString('utf8');
        if (!headerStr.includes('101 Switching Protocols')) {
          reject(new Error('WS upgrade failed: ' + headerStr));
          return;
        }
        upgraded = true;
        buf = buf.subarray(idx + 4);
        resolve({ socket, sendMaskedJson, nextMessage, close: () => socket.destroy() });
      }
      while (upgraded && buf.length >= 2) {
        let len = buf[1] & 0x7f;
        let offset = 2;
        if (len === 126) {
          if (buf.length < 4) return;
          len = buf.readUInt16BE(2);
          offset = 4;
        }
        if (buf.length < offset + len) return;
        const payload = buf.subarray(offset, offset + len).toString('utf8');
        buf = buf.subarray(offset + len);
        dispatch(payload);
      }
    });

    socket.on('error', reject);
  });
}

test('End-to-end: /health, /voice TwiML, /api/simulate (3 known questions), /s/:id, /ws ConversationRelay & phone masking', async () => {
  const cfg = makeTempConfig();
  const { server } = createApp(cfg);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  cfg.publicBaseUrl = base;

  try {
    // 1. Health check
    const healthRes = await fetch(`${base}/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.status, 'ok');

    // 2. Twilio /voice TwiML check
    const voiceRes = await fetch(`${base}/voice`, { method: 'POST', body: 'CallSid=CA123' });
    assert.equal(voiceRes.status, 200);
    const twiml = await voiceRes.text();
    assert.match(twiml, /<ConversationRelay/);
    assert.match(twiml, /interruptible="any"/);
    assert.match(twiml, /language="multi"/);

    // 3. Simulated call with 3 known STM32 questions
    const simSession = 'sim_e2e_001';

    // Q1: 72 MHz, 1 second timer
    const q1 = await (
      await fetch(`${base}/api/simulate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: simSession, message: '72兆主频，定时1秒，PSC和ARR怎么设？' }),
      })
    ).json();
    assert.equal(q1.calculations[0].result.psc, 7199);
    assert.equal(q1.calculations[0].result.arr, 9999);
    assert.ok(q1.snippet && q1.snippet.id);

    // Verify snippet short link JSON API + HTML page
    const snipJson = await (await fetch(`${base}/api/snippets/${q1.snippet.id}`)).json();
    assert.match(snipJson.snippet.code, /Prescaler = 7199/);
    const snipHtml = await (await fetch(`${base}/s/${q1.snippet.id}`)).text();
    assert.match(snipHtml, /Verified Register Settings/);

    // Q2: UART 115200 @ 8 MHz HSI
    const q2 = await (
      await fetch(`${base}/api/simulate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: simSession, message: '串口115200波特率在8兆HSI时钟下误差大怎么办？' }),
      })
    ).json();
    assert.equal(q2.calculations[0].result.brrHex, '0x0045');

    // Q3: PWM 20kHz 25% @ 72MHz
    const q3 = await (
      await fetch(`${base}/api/simulate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: simSession, message: '72MHz timer, 20kHz PWM 25% duty cycle' }),
      })
    ).json();
    assert.equal(q3.calculations[0].result.ccr, 900);

    await fetch(`${base}/api/simulate/end`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: simSession, durationSec: 42 }),
    });

    // 4. Live Twilio ConversationRelay WebSocket test (setup -> prompt -> interrupt -> close)
    const ws = await connectTestWs(port, '/ws');
    ws.sendMaskedJson({
      type: 'setup',
      callSid: 'CA_TEST_999',
      from: '+14155559876',
      to: '+15550001234',
    });
    ws.sendMaskedJson({
      type: 'prompt',
      voicePrompt: '72 MHz clock, 1 second timer, what PSC and ARR?',
      last: true,
    });

    let combined = '';
    while (true) {
      const frame = await ws.nextMessage();
      assert.equal(frame.type, 'text');
      combined += frame.token;
      if (frame.last) break;
    }
    assert.match(combined, /7199/);
    assert.match(combined, /9999/);

    // Send barge-in interrupt
    ws.sendMaskedJson({
      type: 'interrupt',
      utteranceUntilInterrupt: 'For a 1000 millisecond timer',
      durationUntilInterruptMs: 320,
    });
    ws.close();

    await new Promise((r) => setTimeout(r, 80));

    // 5. Verify call logs & strict phone masking (raw number MUST NOT appear anywhere)
    const logsRes = await (await fetch(`${base}/api/logs`)).json();
    const phoneLog = logsRes.logs.find((l) => l.sessionId === 'CA_TEST_999');
    assert.ok(phoneLog, 'Phone call session should be logged');
    assert.equal(phoneLog.maskedCaller, '+1***-***-9876');
    const serialized = JSON.stringify(logsRes);
    assert.equal(serialized.includes('4155559876'), false, 'Raw caller number must never be persisted');

    // 6. Verify Twilio signature utility
    const sig = computeTwilioSignature('secret', 'https://example.com/voice', { CallSid: 'CA1' });
    assert.ok(typeof sig === 'string' && sig.length > 10);
  } finally {
    server.close();
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
    fs.rmSync(cfg.dataDir, { recursive: true, force: true });
  }
});
