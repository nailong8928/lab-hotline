'use strict';

const { TOOL_DEFINITIONS, executeTool } = require('../calculators');
const { SYSTEM_PROMPT, detectLanguage } = require('./prompts');
const { callChatCompletion } = require('./llmClient');
const { runFallbackTurn } = require('./fallbackRouter');
const { sendSnippetSms } = require('../lib/twilioSms');

/**
 * Shared Voice + Web Simulator Agent Orchestrator.
 * Manages per-session conversation history, tool calling, interruption truncation,
 * C code snippet persistence, and optional Twilio SMS delivery.
 */
class LabHotlineOrchestrator {
  constructor({ config, store }) {
    this.config = config;
    this.store = store;
    this.sessions = new Map();
  }

  getOrCreateSession({ sessionId, channel = 'web-sim', rawCaller = null }) {
    if (!this.sessions.has(sessionId)) {
      this.store.createSession({ sessionId, channel, rawCaller });
      this.sessions.set(sessionId, {
        sessionId,
        channel,
        rawCaller, // kept ONLY in RAM for live SMS delivery, NEVER written to disk
        messages: [{ role: 'system', content: SYSTEM_PROMPT }],
        lastSnippet: null,
        activeAbort: null,
      });
    }
    return this.sessions.get(sessionId);
  }

  /**
   * Handles Twilio ConversationRelay barge-in interruption.
   * Aborts any in-flight LLM call and truncates the last assistant message
   * to what the caller actually heard before interrupting.
   */
  handleInterrupt(sessionId, utteranceUntilInterrupt = '') {
    const session = this.sessions.get(sessionId);
    if (!session) return;

    if (session.activeAbort) {
      session.activeAbort.abort(new Error('Caller interrupted'));
      session.activeAbort = null;
    }

    const heard = String(utteranceUntilInterrupt || '').trim();
    for (let i = session.messages.length - 1; i >= 0; i--) {
      if (session.messages[i].role === 'assistant' && session.messages[i].content) {
        if (heard) {
          session.messages[i].content = `${heard} [interrupted by caller]`;
        }
        break;
      }
    }
  }

  async resendLastSnippetSms(sessionId) {
    const session = this.sessions.get(sessionId);
    if (!session || !session.lastSnippet) {
      return { sent: false, reason: 'No calculation snippet generated yet in this call.' };
    }
    const snippetUrl = `${this.config.publicBaseUrl}/s/${session.lastSnippet.id}`;
    const smsBody = `[Lab Hotline] ${session.lastSnippet.title}\n${session.lastSnippet.summary}\nC Code: ${snippetUrl}`;
    return sendSnippetSms({
      twilioConfig: this.config.twilio,
      to: session.rawCaller,
      body: smsBody,
    });
  }

  endSession(sessionId, explicitDurationSec = null) {
    const session = this.sessions.get(sessionId);
    if (session && session.activeAbort) {
      session.activeAbort.abort(new Error('Session ended'));
    }
    this.sessions.delete(sessionId);
    return this.store.endSession(sessionId, explicitDurationSec);
  }

  async handleUserTurn({ sessionId, channel = 'web-sim', rawCaller = null, userText }) {
    const session = this.getOrCreateSession({ sessionId, channel, rawCaller });
    const cleaned = String(userText || '').trim();
    if (!cleaned) {
      return {
        reply: 'Could you repeat that?',
        lang: 'en-US',
        calculations: [],
        snippet: null,
        snippetUrl: null,
        smsResult: null,
        mode: 'empty',
      };
    }

    if (session.activeAbort) {
      session.activeAbort.abort(new Error('Superseded by new turn'));
    }
    const abortController = new AbortController();
    session.activeAbort = abortController;

    session.messages.push({ role: 'user', content: cleaned });

    // Keep history bounded to prevent token bloat
    if (session.messages.length > 25) {
      session.messages = [session.messages[0], ...session.messages.slice(-20)];
    }

    let replyText = '';
    let calculations = [];
    let mode = 'fallback';
    const lang = detectLanguage(cleaned);

    if (this.config.llm.apiKey) {
      try {
        mode = 'llm';
        let rounds = 0;
        while (rounds < 3) {
          rounds += 1;
          const msg = await callChatCompletion({
            llmConfig: this.config.llm,
            messages: session.messages,
            tools: TOOL_DEFINITIONS,
            signal: abortController.signal,
          });

          session.messages.push(msg);

          if (Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
            for (const tc of msg.tool_calls) {
              const fnName = tc.function?.name;
              let args = {};
              try {
                args = JSON.parse(tc.function?.arguments || '{}');
              } catch {
                args = {};
              }
              const toolResult = executeTool(fnName, args);
              if (toolResult.ok) {
                calculations.push(toolResult);
              }
              // Send compact result (without giant C code block) back to LLM to keep voice response fast
              const { code, ...compactForLlm } = toolResult;
              session.messages.push({
                role: 'tool',
                tool_call_id: tc.id,
                content: JSON.stringify(compactForLlm),
              });
            }
            continue;
          }

          replyText = String(msg.content || '').trim();
          break;
        }
      } catch (err) {
        if (abortController.signal.aborted) {
          return { aborted: true, reply: '', lang, calculations: [], snippet: null, snippetUrl: null, smsResult: null, mode };
        }
        // Graceful fallback to deterministic STM32 calculator router if LLM fails
        mode = 'fallback-after-llm-error';
        const fb = runFallbackTurn(cleaned);
        replyText = fb.reply;
        calculations = fb.calculations;
        session.messages.push({ role: 'assistant', content: replyText });
      }
    } else {
      const fb = runFallbackTurn(cleaned);
      replyText = fb.reply;
      calculations = fb.calculations;
      session.messages.push({ role: 'assistant', content: replyText });
    }

    if (session.activeAbort === abortController) {
      session.activeAbort = null;
    }

    // Persist generated C code snippet if any calculator succeeded
    let snippet = null;
    let snippetUrl = null;
    let smsResult = null;

    if (calculations.length > 0) {
      const latest = calculations[calculations.length - 1];
      snippet = this.store.saveSnippet({
        title: latest.title,
        tool: latest.tool,
        summary: latest.summary,
        registers: latest.registers,
        code: latest.code,
        notes: latest.notes || [],
      });
      session.lastSnippet = snippet;
      snippetUrl = `${this.config.publicBaseUrl}/s/${snippet.id}`;

      if (channel === 'phone' && session.rawCaller) {
        const smsBody = `[Lab Hotline] ${snippet.title}\n${snippet.summary}\nC Code: ${snippetUrl}`;
        smsResult = await sendSnippetSms({
          twilioConfig: this.config.twilio,
          to: session.rawCaller,
          body: smsBody,
        });
      }
    }

    this.store.recordTurn(sessionId, {
      question: cleaned,
      answer: replyText,
      calculations,
      snippetId: snippet ? snippet.id : null,
      smsSent: Boolean(smsResult && smsResult.sent),
    });

    return {
      aborted: false,
      reply: replyText,
      lang: detectLanguage(replyText) || lang,
      calculations,
      snippet,
      snippetUrl,
      smsResult,
      mode,
    };
  }
}

module.exports = { LabHotlineOrchestrator };
