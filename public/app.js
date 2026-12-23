(() => {
  const phoneDisplay = document.getElementById('phone-number-display');
  const stackStatus = document.getElementById('stack-status');
  const toggleCallBtn = document.getElementById('toggle-call-btn');
  const callTimerEl = document.getElementById('call-timer');
  const transcriptEl = document.getElementById('transcript');
  const simForm = document.getElementById('sim-form');
  const simInput = document.getElementById('sim-input');
  const micBtn = document.getElementById('mic-btn');
  const ttsToggle = document.getElementById('tts-toggle');
  const speechLangSel = document.getElementById('speech-lang');
  const stopTtsBtn = document.getElementById('stop-tts-btn');
  const scrollSimBtn = document.getElementById('scroll-sim-btn');
  const refreshLogsBtn = document.getElementById('refresh-logs-btn');
  const logsTbody = document.getElementById('logs-tbody');

  const snippetEmpty = document.getElementById('snippet-empty');
  const snippetContent = document.getElementById('snippet-content');
  const snippetMeta = document.getElementById('snippet-meta');
  const snippetCode = document.getElementById('snippet-code');
  const snippetNotes = document.getElementById('snippet-notes');
  const snippetOpenLink = document.getElementById('snippet-open-link');
  const copyCodeBtn = document.getElementById('copy-code-btn');

  let activeSessionId = null;
  let callStartMs = null;
  let timerInterval = null;
  let recognition = null;
  let isListening = false;
  let currentSnippetCode = '';

  function formatDuration(sec) {
    const s = Math.max(0, Math.floor(sec));
    const mm = String(Math.floor(s / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }

  function stopSpeaking() {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  function speak(text, lang) {
    if (!ttsToggle.checked || !('speechSynthesis' in window)) return;
    stopSpeaking();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = lang || 'en-US';
    utter.rate = 1.05;
    window.speechSynthesis.speak(utter);
  }

  function appendMessage(role, text, metaHtml = '') {
    const div = document.createElement('div');
    div.className = `msg msg-${role}`;
    div.textContent = text;
    if (metaHtml) {
      const meta = document.createElement('span');
      meta.className = 'msg-meta';
      meta.innerHTML = metaHtml;
      div.appendChild(meta);
    }
    transcriptEl.appendChild(div);
    transcriptEl.scrollTop = transcriptEl.scrollHeight;
  }

  function startCall() {
    if (activeSessionId) return;
    activeSessionId = 'web_' + Math.random().toString(36).slice(2, 10);
    callStartMs = Date.now();
    toggleCallBtn.textContent = 'End Call';
    toggleCallBtn.classList.remove('btn-primary');
    toggleCallBtn.classList.add('btn-danger');
    transcriptEl.innerHTML = '';

    const greeting =
      'Lab Hotline connected! Ask me any STM32 Timer, PWM, UART, or ADC question in English or Chinese.';
    appendMessage('agent', greeting);
    speak(greeting, 'en-US');

    timerInterval = setInterval(() => {
      const sec = (Date.now() - callStartMs) / 1000;
      callTimerEl.textContent = formatDuration(sec);
    }, 500);
  }

  async function endCall() {
    if (!activeSessionId) return;
    stopSpeaking();
    const durationSec = Math.max(1, Math.round((Date.now() - callStartMs) / 1000));
    const sid = activeSessionId;
    activeSessionId = null;
    clearInterval(timerInterval);
    toggleCallBtn.textContent = 'Start Call';
    toggleCallBtn.classList.remove('btn-danger');
    toggleCallBtn.classList.add('btn-primary');
    appendMessage('system', `Call ended (${formatDuration(durationSec)}). Saved to masked call logs.`);

    try {
      await fetch('/api/simulate/end', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: sid, durationSec }),
      });
    } catch {
      // ignore network error on hangup
    }
    loadLogs();
  }

  function renderSnippet(snippet, snippetUrl) {
    if (!snippet) return;
    currentSnippetCode = snippet.code || '';
    snippetEmpty.classList.add('hidden');
    snippetContent.classList.remove('hidden');
    snippetOpenLink.classList.remove('hidden');
    copyCodeBtn.classList.remove('hidden');
    snippetOpenLink.href = `/s/${encodeURIComponent(snippet.id)}`;
    snippetOpenLink.textContent = `Open /s/${snippet.id}`;

    snippetMeta.innerHTML = '';
    for (const [k, v] of Object.entries(snippet.registers || {})) {
      const item = document.createElement('div');
      item.className = 'reg-item';
      item.innerHTML = `<span class="reg-key"></span><span class="reg-val"></span>`;
      item.querySelector('.reg-key').textContent = k;
      item.querySelector('.reg-val').textContent = v;
      snippetMeta.appendChild(item);
    }

    snippetCode.textContent = snippet.code || '';
    snippetNotes.innerHTML = '';
    for (const note of snippet.notes || []) {
      const li = document.createElement('li');
      li.textContent = note;
      snippetNotes.appendChild(li);
    }
  }

  async function sendQuestion(text) {
    const q = String(text || '').trim();
    if (!q) return;
    stopSpeaking(); // Barge-in behavior
    if (!activeSessionId) startCall();

    appendMessage('user', q);
    simInput.value = '';

    try {
      const res = await fetch('/api/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: activeSessionId, message: q }),
      });
      const data = await res.json();
      if (!res.ok) {
        appendMessage('system', data.error || 'Error running simulator');
        return;
      }

      let metaHtml = '';
      if (data.snippet) {
        const safeId = encodeURIComponent(data.snippet.id);
        metaHtml = `C code ready: <a href="/s/${safeId}" target="_blank" rel="noopener">/s/${safeId}</a> (${data.snippet.summary})`;
        renderSnippet(data.snippet, data.snippetUrl);
      }

      appendMessage('agent', data.reply, metaHtml);
      speak(data.reply, data.lang);
      loadLogs();
    } catch (err) {
      appendMessage('system', 'Network error: ' + err.message);
    }
  }

  async function loadConfig() {
    try {
      const res = await fetch('/api/config');
      const cfg = await res.json();
      phoneDisplay.textContent = cfg.phoneNumber || 'Not configured yet (set TWILIO_PHONE_NUMBER)';
      stackStatus.textContent = `Engine: ${cfg.llmModel} · SMS: ${cfg.smsConfigured ? 'Ready' : 'Web Link Fallback'}`;
    } catch {
      phoneDisplay.textContent = 'Unavailable';
    }
  }

  async function loadLogs() {
    try {
      const res = await fetch('/api/logs?limit=25');
      const data = await res.json();
      const logs = data.logs || [];
      if (logs.length === 0) {
        logsTbody.innerHTML = '<tr><td colspan="6" class="muted center">No calls logged yet. Try the simulator above!</td></tr>';
        return;
      }
      logsTbody.innerHTML = '';
      for (const log of logs) {
        const tr = document.createElement('tr');
        const timeStr = new Date(log.startedAt).toLocaleString();
        const channelClass = log.channel === 'phone' ? 'phone' : '';
        const questions = (log.turns || []).map((t) => t.question).join(' | ') || '—';
        const results = (log.calculations || []).map((c) => c.summary).join(' ; ');
        const linksHtml = (log.snippetIds || [])
          .map((id) => `<a href="/s/${encodeURIComponent(id)}" target="_blank" rel="noopener">/s/${id}</a>`)
          .join(', ') || '—';

        tr.innerHTML = `
          <td></td>
          <td><span class="channel-pill ${channelClass}"></span></td>
          <td><code></code></td>
          <td><div class="q-text"></div><div class="muted r-text"></div></td>
          <td>${linksHtml}</td>
          <td><code>${formatDuration(log.durationSec || 0)}</code></td>
        `;
        tr.children[0].textContent = timeStr;
        tr.querySelector('.channel-pill').textContent = log.channel === 'phone' ? 'Twilio Phone' : 'Web Sim';
        tr.children[2].querySelector('code').textContent = log.maskedCaller || 'Unknown';
        tr.querySelector('.q-text').textContent = questions;
        tr.querySelector('.r-text').textContent = results;
        logsTbody.appendChild(tr);
      }
    } catch {
      logsTbody.innerHTML = '<tr><td colspan="6" class="muted center">Failed to load call logs.</td></tr>';
    }
  }

  // Web Speech API microphone setup
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SpeechRecognition) {
    recognition = new SpeechRecognition();
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      isListening = true;
      micBtn.classList.add('listening');
      micBtn.textContent = 'Stop';
    };
    recognition.onend = () => {
      isListening = false;
      micBtn.classList.remove('listening');
      micBtn.textContent = 'Mic';
    };
    recognition.onresult = (event) => {
      const spoken = event.results?.[0]?.[0]?.transcript || '';
      if (spoken) sendQuestion(spoken);
    };
    recognition.onerror = (event) => {
      appendMessage('system', `Mic error: ${event.error}. You can type your question below.`);
    };

    micBtn.addEventListener('click', () => {
      stopSpeaking(); // Barge-in when user clicks mic
      if (isListening) {
        recognition.stop();
      } else {
        recognition.lang = speechLangSel.value;
        recognition.start();
      }
    });
  } else {
    micBtn.disabled = true;
    micBtn.title = 'Web Speech API not supported in this browser; use text input';
  }

  toggleCallBtn.addEventListener('click', () => {
    if (activeSessionId) endCall();
    else startCall();
  });

  stopTtsBtn.addEventListener('click', () => {
    stopSpeaking();
    appendMessage('system', 'Playback interrupted (barge-in).');
  });

  scrollSimBtn.addEventListener('click', () => {
    document.getElementById('simulator-section').scrollIntoView({ behavior: 'smooth' });
    startCall();
  });

  simForm.addEventListener('submit', (e) => {
    e.preventDefault();
    sendQuestion(simInput.value);
  });

  document.querySelectorAll('.chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      sendQuestion(chip.getAttribute('data-q'));
    });
  });

  copyCodeBtn.addEventListener('click', async () => {
    if (!currentSnippetCode) return;
    try {
      await navigator.clipboard.writeText(currentSnippetCode);
      copyCodeBtn.textContent = 'Copied!';
      setTimeout(() => (copyCodeBtn.textContent = 'Copy C'), 1500);
    } catch {
      copyCodeBtn.textContent = 'Copy failed';
    }
  });

  refreshLogsBtn.addEventListener('click', loadLogs);

  loadConfig();
  loadLogs();
})();
