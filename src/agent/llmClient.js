'use strict';

/**
 * OpenAI-compatible Chat Completions client using native fetch.
 * Works with OpenAI, Groq, DeepSeek, OpenRouter, Gemini OpenAI-compat, Ollama, etc.
 */
async function callChatCompletion({ llmConfig, messages, tools = null, signal = null }) {
  const { baseUrl, apiKey, model, temperature, timeoutMs } = llmConfig;
  if (!apiKey) {
    throw new Error('LLM_API_KEY is not configured');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new Error('LLM request timed out')), timeoutMs || 20000);

  const onExternalAbort = () => controller.abort(signal.reason);
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timeout);
      throw new Error('Aborted');
    }
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const body = {
      model,
      messages,
      temperature: Number.isFinite(temperature) ? temperature : 0.2,
    };
    if (tools && tools.length > 0) {
      body.tools = tools;
      body.tool_choice = 'auto';
    }

    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || `HTTP ${res.status}`;
      throw new Error(`LLM API error: ${msg}`);
    }

    const choice = data?.choices?.[0];
    if (!choice || !choice.message) {
      throw new Error('LLM API returned empty choices');
    }
    return choice.message;
  } finally {
    clearTimeout(timeout);
    if (signal) signal.removeEventListener('abort', onExternalAbort);
  }
}

module.exports = { callChatCompletion };
