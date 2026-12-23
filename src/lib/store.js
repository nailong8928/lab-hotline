'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { maskPhoneNumber } = require('./mask');

const MAX_CALL_LOGS = 200;
const MAX_SNIPPETS = 500;

/**
 * Lightweight privacy-first JSON store.
 * - Never stores audio recordings.
 * - Never stores raw/unmasked caller phone numbers.
 */
class Store {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.logsFile = path.join(dataDir, 'call_logs.json');
    this.snippetsFile = path.join(dataDir, 'snippets.json');
    this.logs = [];
    this.snippets = new Map();
    this._ensureLoaded();
  }

  _ensureLoaded() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    if (fs.existsSync(this.logsFile)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.logsFile, 'utf8'));
        if (Array.isArray(parsed)) this.logs = parsed;
      } catch {
        this.logs = [];
      }
    }
    if (fs.existsSync(this.snippetsFile)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.snippetsFile, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          for (const [k, v] of Object.entries(parsed)) {
            this.snippets.set(k, v);
          }
        }
      } catch {
        this.snippets = new Map();
      }
    }
  }

  _persistLogs() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.writeFileSync(this.logsFile, JSON.stringify(this.logs.slice(0, MAX_CALL_LOGS), null, 2));
  }

  _persistSnippets() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const entries = Array.from(this.snippets.entries()).slice(-MAX_SNIPPETS);
    this.snippets = new Map(entries);
    fs.writeFileSync(this.snippetsFile, JSON.stringify(Object.fromEntries(entries), null, 2));
  }

  createSession({ sessionId, channel, rawCaller }) {
    const id = sessionId || crypto.randomBytes(6).toString('hex');
    const existing = this.logs.find((l) => l.sessionId === id);
    if (existing) return existing;

    const record = {
      sessionId: id,
      channel: channel || 'web-sim',
      maskedCaller: maskPhoneNumber(rawCaller || (channel === 'phone' ? '' : 'web-sim')),
      startedAt: new Date().toISOString(),
      endedAt: null,
      durationSec: 0,
      turns: [],
      calculations: [],
      snippetIds: [],
      smsSentCount: 0,
    };
    this.logs.unshift(record);
    if (this.logs.length > MAX_CALL_LOGS) this.logs.length = MAX_CALL_LOGS;
    this._persistLogs();
    return record;
  }

  recordTurn(sessionId, { question, answer, calculations = [], snippetId = null, smsSent = false }) {
    let record = this.logs.find((l) => l.sessionId === sessionId);
    if (!record) {
      record = this.createSession({ sessionId, channel: 'web-sim', rawCaller: 'web-sim' });
    }
    record.turns.push({
      at: new Date().toISOString(),
      question: String(question || '').slice(0, 600),
      answer: String(answer || '').slice(0, 1200),
    });
    for (const calc of calculations) {
      record.calculations.push({
        tool: calc.tool,
        summary: calc.summary,
        params: calc.params,
        result: calc.result,
      });
    }
    if (snippetId && !record.snippetIds.includes(snippetId)) {
      record.snippetIds.push(snippetId);
    }
    if (smsSent) {
      record.smsSentCount += 1;
    }
    record.durationSec = Math.max(
      record.durationSec,
      Math.round((Date.now() - Date.parse(record.startedAt)) / 1000)
    );
    this._persistLogs();
    return record;
  }

  endSession(sessionId, explicitDurationSec = null) {
    const record = this.logs.find((l) => l.sessionId === sessionId);
    if (!record) return null;
    record.endedAt = new Date().toISOString();
    if (typeof explicitDurationSec === 'number' && Number.isFinite(explicitDurationSec) && explicitDurationSec >= 0) {
      record.durationSec = Math.round(explicitDurationSec);
    } else {
      record.durationSec = Math.max(
        1,
        Math.round((Date.now() - Date.parse(record.startedAt)) / 1000)
      );
    }
    this._persistLogs();
    return record;
  }

  listLogs(limit = 50) {
    return this.logs.slice(0, Math.min(limit, MAX_CALL_LOGS));
  }

  saveSnippet({ title, tool, summary, registers, code, notes = [], language = 'c' }) {
    const id = crypto.randomBytes(4).toString('base64url').slice(0, 6);
    const snippet = {
      id,
      createdAt: new Date().toISOString(),
      title,
      tool,
      summary,
      registers,
      code,
      notes,
      language,
    };
    this.snippets.set(id, snippet);
    this._persistSnippets();
    return snippet;
  }

  getSnippet(id) {
    if (!id) return null;
    return this.snippets.get(String(id).trim()) || null;
  }
}

module.exports = { Store };
