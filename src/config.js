'use strict';

const path = require('node:path');
const { loadEnv } = require('./lib/env');

loadEnv();

function parseBool(value, fallback = false) {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
}

function getConfig() {
  const port = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
  const publicBaseUrl = (process.env.PUBLIC_BASE_URL || `http://localhost:${port}`).replace(/\/+$/, '');
  const dataDir = path.resolve(process.cwd(), process.env.DATA_DIR || './data');

  return {
    port,
    publicBaseUrl,
    dataDir,
    llm: {
      baseUrl: (process.env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
      apiKey: (process.env.LLM_API_KEY || '').trim(),
      model: (process.env.LLM_MODEL || 'gpt-4o-mini').trim(),
      temperature: Number.parseFloat(process.env.LLM_TEMPERATURE || '0.2'),
      timeoutMs: Number.parseInt(process.env.LLM_TIMEOUT_MS || '20000', 10) || 20000,
    },
    twilio: {
      accountSid: (process.env.TWILIO_ACCOUNT_SID || '').trim(),
      authToken: (process.env.TWILIO_AUTH_TOKEN || '').trim(),
      phoneNumber: (process.env.TWILIO_PHONE_NUMBER || '').trim(),
      validateSignature: parseBool(process.env.TWILIO_VALIDATE_SIGNATURE, false),
      enableSmsDelivery: parseBool(process.env.ENABLE_SMS_DELIVERY, true),
    },
    voice: {
      language: (process.env.CONVERSATION_LANGUAGE || 'multi').trim(),
      sttProvider: (process.env.CONVERSATION_STT_PROVIDER || 'Deepgram').trim(),
      ttsProvider: (process.env.CONVERSATION_TTS_PROVIDER || 'ElevenLabs').trim(),
      ttsVoice: (process.env.CONVERSATION_TTS_VOICE || '').trim(),
    },
  };
}

module.exports = { getConfig };
