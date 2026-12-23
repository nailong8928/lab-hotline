'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { getConfig } = require('./config');
const { Store } = require('./lib/store');
const { attachWebSocketServer } = require('./lib/wsServer');
const { verifyTwilioSignature } = require('./lib/twilioAuth');
const { LabHotlineOrchestrator } = require('./agent/orchestrator');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function readBody(req, maxBytes = 65536) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendFile(res, filePath) {
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const content = fs.readFileSync(filePath);
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': content.length,
  });
  res.end(content);
}

function buildConversationRelayTwiml(config, req) {
  const forwardedProto = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:' + config.port;
  let wsUrl;

  if (config.publicBaseUrl && !config.publicBaseUrl.includes('localhost')) {
    wsUrl = config.publicBaseUrl.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:') + '/ws';
  } else {
    const wsProto = forwardedProto === 'https' ? 'wss' : 'ws';
    wsUrl = `${wsProto}://${host}/ws`;
  }

  const attrs = [
    `url="${escapeXml(wsUrl)}"`,
    `welcomeGreeting="${escapeXml('Lab Hotline here! Ask me any STM32 timer, PWM, UART, or ADC question in English or Chinese. 你好，这里是STM32实验热线，请问有什么参数需要计算？')}"`,
    'welcomeGreetingInterruptible="any"',
    'interruptible="any"',
    'interruptSensitivity="medium"',
    'ignoreBackchannel="true"',
    `language="${escapeXml(config.voice.language)}"`,
    `transcriptionProvider="${escapeXml(config.voice.sttProvider)}"`,
    `ttsProvider="${escapeXml(config.voice.ttsProvider)}"`,
    'hints="STM32,PSC,ARR,CCR,PWM,UART,USART,ADC,BRR,115200,72MHz,168MHz,HAL,定时器,波特率,占空比,采样率"',
  ];
  if (config.voice.ttsVoice) {
    attrs.push(`voice="${escapeXml(config.voice.ttsVoice)}"`);
  }

  return `<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n  <Connect>\n    <ConversationRelay ${attrs.join(' ')} />\n  </Connect>\n</Response>`;
}

/**
 * Splits a spoken response into sentence-sized chunks for low-latency TTS streaming
 * over Twilio ConversationRelay WebSocket.
 */
function chunkForTts(text) {
  const parts = String(text)
    .split(/(?<=[.!?。！？])\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [String(text)];
}

function createApp(customConfig = null) {
  const config = customConfig || getConfig();
  const store = new Store(config.dataDir);
  const orchestrator = new LabHotlineOrchestrator({ config, store });
  const publicDir = path.resolve(__dirname, '../public');

  const server = http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const pathname = urlObj.pathname;

      // Health check
      if (pathname === '/health' && req.method === 'GET') {
        return sendJson(res, 200, {
          status: 'ok',
          service: 'lab-hotline',
          llmMode: config.llm.apiKey ? `openai-compat (${config.llm.model})` : 'local-deterministic-fallback',
          timestamp: new Date().toISOString(),
        });
      }

      // Public client config (never exposes secrets)
      if (pathname === '/api/config' && req.method === 'GET') {
        return sendJson(res, 200, {
          phoneNumber: config.twilio.phoneNumber || null,
          publicBaseUrl: config.publicBaseUrl,
          llmConfigured: Boolean(config.llm.apiKey),
          llmModel: config.llm.apiKey ? config.llm.model : 'Local Deterministic STM32 Engine',
          smsConfigured: Boolean(config.twilio.accountSid && config.twilio.authToken && config.twilio.phoneNumber),
          voiceStack: {
            protocol: 'Twilio ConversationRelay',
            language: config.voice.language,
            sttProvider: config.voice.sttProvider,
            ttsProvider: config.voice.ttsProvider,
            bargeIn: true,
          },
        });
      }

      // Twilio Voice Webhook -> returns <ConversationRelay> TwiML
      if (pathname === '/voice' && (req.method === 'POST' || req.method === 'GET')) {
        let params = {};
        if (req.method === 'POST') {
          const raw = await readBody(req);
          params = Object.fromEntries(new URLSearchParams(raw));
        }

        if (config.twilio.validateSignature && config.twilio.authToken) {
          const sig = req.headers['x-twilio-signature'];
          const fullUrl = `${config.publicBaseUrl}${req.url}`;
          if (!verifyTwilioSignature(config.twilio.authToken, sig, fullUrl, params)) {
            res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Invalid Twilio Signature');
            return;
          }
        }

        const twiml = buildConversationRelayTwiml(config, req);
        res.writeHead(200, {
          'Content-Type': 'text/xml; charset=utf-8',
          'Content-Length': Buffer.byteLength(twiml),
        });
        res.end(twiml);
        return;
      }

      // Web Call Simulator endpoint (shares exact same orchestrator as phone calls)
      if (pathname === '/api/simulate' && req.method === 'POST') {
        const raw = await readBody(req);
        let payload = {};
        try {
          payload = JSON.parse(raw || '{}');
        } catch {
          return sendJson(res, 400, { error: 'Invalid JSON body' });
        }

        const sessionId = payload.sessionId || `web_${crypto.randomBytes(4).toString('hex')}`;
        const message = String(payload.message || '').trim();
        if (!message) {
          return sendJson(res, 400, { error: 'message is required' });
        }

        const result = await orchestrator.handleUserTurn({
          sessionId,
          channel: 'web-sim',
          rawCaller: 'web-sim',
          userText: message,
        });

        return sendJson(res, 200, {
          sessionId,
          reply: result.reply,
          lang: result.lang,
          mode: result.mode,
          calculations: result.calculations.map(({ code, ...rest }) => rest),
          snippet: result.snippet,
          snippetUrl: result.snippetUrl,
        });
      }

      // End simulated call (finalizes call duration in log)
      if (pathname === '/api/simulate/end' && req.method === 'POST') {
        const raw = await readBody(req);
        let payload = {};
        try {
          payload = JSON.parse(raw || '{}');
        } catch {
          return sendJson(res, 400, { error: 'Invalid JSON body' });
        }
        const record = orchestrator.endSession(payload.sessionId, payload.durationSec);
        return sendJson(res, 200, { ok: true, session: record });
      }

      // Masked Call Logs API
      if (pathname === '/api/logs' && req.method === 'GET') {
        const limit = Number.parseInt(urlObj.searchParams.get('limit') || '50', 10) || 50;
        return sendJson(res, 200, { logs: store.listLogs(limit) });
      }

      // Snippet JSON API
      if (pathname.startsWith('/api/snippets/') && req.method === 'GET') {
        const id = pathname.slice('/api/snippets/'.length);
        const snippet = store.getSnippet(id);
        if (!snippet) return sendJson(res, 404, { error: 'Snippet not found' });
        return sendJson(res, 200, { snippet });
      }

      // Short-link Snippet HTML page (/s/:id)
      if (pathname.startsWith('/s/') && req.method === 'GET') {
        return sendFile(res, path.join(publicDir, 'snippet.html'));
      }

      // Static frontend assets
      if (req.method === 'GET') {
        const safeRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
        const resolved = path.resolve(publicDir, safeRel);
        if (resolved.startsWith(publicDir) && fs.existsSync(resolved) && !fs.statSync(resolved).isDirectory()) {
          return sendFile(res, resolved);
        }
      }

      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
    } catch (err) {
      console.error('[HTTP Error]', err);
      sendJson(res, 500, { error: 'Internal server error' });
    }
  });

  // Attach Twilio ConversationRelay WebSocket server on /ws
  attachWebSocketServer(server, {
    path: '/ws',
    verifyClient: (req) => {
      if (!config.twilio.validateSignature || !config.twilio.authToken) return true;
      const sig = req.headers['x-twilio-signature'];
      const wsUrl = config.publicBaseUrl.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:') + req.url;
      return verifyTwilioSignature(config.twilio.authToken, sig, wsUrl, {});
    },
    onConnection: (ws) => {
      let currentSessionId = null;

      ws.on('message', async (raw) => {
        let msg;
        try {
          msg = JSON.parse(raw);
        } catch {
          return;
        }

        switch (msg.type) {
          case 'setup': {
            currentSessionId = msg.callSid || msg.sessionId || `call_${crypto.randomBytes(4).toString('hex')}`;
            orchestrator.getOrCreateSession({
              sessionId: currentSessionId,
              channel: 'phone',
              rawCaller: msg.from || '',
            });
            break;
          }

          case 'prompt': {
            // Wait for finalized turn (ignore partial prompts if partialPrompts is ever enabled)
            if (msg.last === false) break;
            if (!currentSessionId) {
              currentSessionId = `call_${crypto.randomBytes(4).toString('hex')}`;
              orchestrator.getOrCreateSession({ sessionId: currentSessionId, channel: 'phone', rawCaller: '' });
            }
            const voicePrompt = String(msg.voicePrompt || '').trim();
            if (!voicePrompt) break;

            const result = await orchestrator.handleUserTurn({
              sessionId: currentSessionId,
              channel: 'phone',
              userText: voicePrompt,
            });

            if (result.aborted || ws.readyState !== 1) break;

            // Stream sentence chunks as ConversationRelay text tokens
            const chunks = chunkForTts(result.reply);
            chunks.forEach((chunk, idx) => {
              const isLast = idx === chunks.length - 1;
              ws.send({
                type: 'text',
                token: isLast ? chunk : `${chunk} `,
                last: isLast,
                lang: result.lang,
              });
            });
            break;
          }

          case 'interrupt': {
            if (currentSessionId) {
              orchestrator.handleInterrupt(currentSessionId, msg.utteranceUntilInterrupt || '');
            }
            break;
          }

          case 'dtmf': {
            if (!currentSessionId) break;
            if (msg.digit === '1') {
              const sms = await orchestrator.resendLastSnippetSms(currentSessionId);
              ws.send({
                type: 'text',
                token: sms.sent
                  ? 'I just resent your latest STM32 C code link by SMS.'
                  : 'I could not send an SMS right now, please check the web dashboard for your code link.',
                last: true,
              });
            } else if (msg.digit === '0') {
              ws.send({
                type: 'text',
                token: 'You can ask about STM32 timer PSC and ARR, PWM duty cycle, UART baud rate error, or ADC sampling rate. Press 1 anytime to resend your latest C code link.',
                last: true,
              });
            }
            break;
          }

          default:
            break;
        }
      });

      ws.on('close', () => {
        if (currentSessionId) {
          orchestrator.endSession(currentSessionId);
        }
      });
    },
  });

  return { server, store, orchestrator, config };
}

if (require.main === module) {
  const { server, config } = createApp();
  server.listen(config.port, () => {
    console.log(`Lab Hotline listening on http://localhost:${config.port}`);
    console.log(`Twilio Voice Webhook: ${config.publicBaseUrl}/voice`);
    console.log(`ConversationRelay WS: ${config.publicBaseUrl.replace(/^http/, 'ws')}/ws`);
    console.log(
      `LLM Mode: ${config.llm.apiKey ? `${config.llm.model} (${config.llm.baseUrl})` : 'Local Deterministic STM32 Fallback (set LLM_API_KEY for full LLM)'}`
    );
  });
}

module.exports = { createApp };
