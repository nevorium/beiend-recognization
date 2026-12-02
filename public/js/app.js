'use strict';
/* ═══════════════════════════════════════════════════════════════
   SuaraTeks — Frontend App
   Web Speech / Whisper API  →  Transkrip Mentah  →  Otak  →  Hasil
   ═══════════════════════════════════════════════════════════════ */

// ─────────────────────────── Util ───────────────────────────
const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => [...(root || document).querySelectorAll(sel)];
const escapeHTML = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const countWords = (t) => (String(t).trim().match(/\S+/g) || []).length;
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

function toast(msg, ms) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), ms || 2800);
}

async function copyText(text) {
  if (!text || !text.trim()) { toast('Tidak ada teks untuk disalin'); return false; }
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch { /* abaikan */ }
    ta.remove();
  }
  toast('Tersalin ke papan klip ✓');
  return true;
}

function downloadText(filename, text) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

// ─────────────────────────── Mode definitions ───────────────────────────
const MODES = [
  { id: 'rapi',        emoji: '✨', name: 'Rapi',         desc: 'Natural sehari-hari — bersih tanpa kaku. Slang yang wajar tetap boleh.' },
  { id: 'formal',      emoji: '🎓', name: 'Formal',       desc: 'Ragam baku penuh (saya / Anda / tidak). Untuk korespondensi & dokumen resmi.' },
  { id: 'profesional', emoji: '💼', name: 'Profesional',  desc: 'Diksi bisnis yang sopan, padat, dan jelas. Pas ke klien & stakeholder.' },
  { id: 'ringkas',     emoji: '⚡', name: 'Ringkas',      desc: 'Versi sependek mungkin — nol basa-basi, informasi tetap lengkap.' },
  { id: 'poin',        emoji: '📋', name: 'Poin-poin',    desc: 'Otomatis jadi daftar butir yang terstruktur, urut dari yang terpenting.' },
];

const STT_LABELS = { webspeech: 'Web Speech', openai: 'OpenAI Whisper', groq: 'Groq Whisper', custom: 'Whisper kustom' };

const DEFAULT_SETTINGS = {
  lang: 'auto',
  mode: 'rapi',
  voiceCommands: false,
  autoImprove: true,
  stt: { mode: 'webspeech', provider: 'groq', apiKey: '', baseUrl: '', model: '' },
  brain: { provider: 'local', name: '', baseUrl: '', model: '', apiKey: '' },
};

// ─────────────────────────── State ───────────────────────────
let settings = loadSettings();
let history = loadHistory();
const state = {
  listening: false,
  finalText: '',
  interim: '',
  timerStart: 0,
  timerInterval: null,
  recognition: null,
  mediaRecorder: null,
  mediaChunks: [],
  audioStream: null,
  analyser: null,
  audioCtx: null,
  rafId: null,
  recordingMime: '',
  lastRaw: '',
  lastCorrected: '',
};

// ─────────────────────────── Settings persistence ───────────────────────────
function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem('suarateks.settings.v1') || 'null');
    if (!saved) return structuredClone(DEFAULT_SETTINGS);
    return {
      ...structuredClone(DEFAULT_SETTINGS), ...saved,
      stt: { ...DEFAULT_SETTINGS.stt, ...(saved.stt || {}) },
      brain: { ...DEFAULT_SETTINGS.brain, ...(saved.brain || {}) },
    };
  } catch { return structuredClone(DEFAULT_SETTINGS); }
}
function saveSettings() { localStorage.setItem('suarateks.settings.v1', JSON.stringify(settings)); }

function loadHistory() {
  try { return JSON.parse(localStorage.getItem('suarateks.history.v1') || '[]'); }
  catch { return []; }
}
function saveHistory() {
  try { localStorage.setItem('suarateks.history.v1', JSON.stringify(history.slice(0, 30))); }
  catch { /* kuota penuh — biarkan */ }
}

// ─────────────────────────── Element refs ───────────────────────────
const rawDiv = $('#raw-text');
const interimLine = $('#interim-line');
const resultDiv = $('#result-text');
const resultSkeleton = $('#result-skeleton');
const brainNotes = $('#brain-notes');
const brainNotesList = $('#brain-notes-list');
const warnBanner = $('#warn-banner');
const confidenceWrap = $('#confidence-wrap');
const confidenceFill = $('#confidence-fill');
const confidenceValue = $('#confidence-value');
const providerBadge = $('#provider-badge');

// ─────────────────────────── Level meter (canvas) ───────────────────────────
const canvas = $('#waveform');
const ctx2d = canvas.getContext('2d');
const DPR = Math.min(2, window.devicePixelRatio || 1);

function resizeCanvas() {
  const w = canvas.parentElement.clientWidth;
  canvas.width = Math.floor(w * DPR);
  canvas.height = Math.floor(96 * DPR);
  ctx2d.setTransform(DPR, 0, 0, DPR, 0, 0);
  canvas.style.width = w + 'px';
}
window.addEventListener('resize', () => { resizeCanvas(); });

function drawWave(time) {
  const w = canvas.width / DPR, h = 96;
  ctx2d.clearRect(0, 0, w, h);
  const analyser = state.analyser;
  if (analyser && state.listening) {
    const data = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(data);
    const bars = 72, gap = 3;
    const barW = Math.max(2, (w - gap * (bars - 1)) / bars);
    for (let i = 0; i < bars; i++) {
      const idx = Math.floor(Math.pow(i / bars, 1.35) * data.length * 0.72);
      const v = data[idx] / 255;
      const barH = 4 + v * (h - 10);
      const x = i * (barW + gap);
      const y = (h - barH) / 2;
      const g = ctx2d.createLinearGradient(0, y, 0, y + barH);
      g.addColorStop(0, 'rgba(34,211,238,0.95)');
      g.addColorStop(1, 'rgba(99,102,241,0.95)');
      ctx2d.fillStyle = g;
      ctx2d.beginPath();
      if (ctx2d.roundRect) ctx2d.roundRect(x, y, barW, barH, barW / 2); else ctx2d.rect(x, y, barW, barH);
      ctx2d.fill();
    }
  } else {
    // garis sine lembut saat idle
    ctx2d.lineWidth = 2;
    for (let wave = 0; wave < 2; wave++) {
      ctx2d.beginPath();
      const amp = wave ? 6 : 10, speed = wave ? 0.9 : 0.6, yBase = h / 2 + (wave ? 6 : -4);
      for (let x = 0; x <= w; x += 6) {
        const y = yBase + Math.sin(x * 0.028 + time * 0.0011 * speed * 60 + wave * 1.7) * amp;
        x === 0 ? ctx2d.moveTo(x, y) : ctx2d.lineTo(x, y);
      }
      ctx2d.strokeStyle = wave ? 'rgba(34,211,238,0.35)' : 'rgba(99,102,241,0.45)';
      ctx2d.stroke();
    }
  }
  state.rafId = requestAnimationFrame(drawWave);
}

// ─────────────────────────── STT: Web Speech ───────────────────────────
const SpeechRecognitionImpl = window.SpeechRecognition || window.webkitSpeechRecognition || null;

function webSpeechLang() {
  if (settings.lang === 'id') return 'id-ID';
  if (settings.lang === 'en') return 'en-US';
  return (navigator.language || 'id-ID').toLowerCase().startsWith('id') ? 'id-ID' : 'en-US';
}

function startWebSpeech() {
  if (!SpeechRecognitionImpl) {
    toast('Browser ini tidak mendukung Web Speech. Pakai Chrome, atau aktifkan Whisper API di Pengaturan.', 5000);
    return false;
  }
  const rec = new SpeechRecognitionImpl();
  rec.continuous = true;
  rec.interimResults = true;
  rec.lang = webSpeechLang();
  rec.maxAlternatives = 1;

  rec.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const res = event.results[i];
      const text = res[0].transcript;
      if (res.isFinal) {
        state.finalText += (state.finalText && !/\s$/.test(state.finalText) ? ' ' : '') + text.trim();
      } else {
        interim += text;
      }
    }
    state.interim = interim;
    interimLine.textContent = interim;
    syncRawFromState();
  };
  rec.onerror = (event) => {
    if (event.error === 'no-speech') return; // diabaikan; sesi tetap jalan
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      toast('Akses mikrofon ditolak. Izinkan mikrofon di browser lalu coba lagi.', 5000);
      stopListening();
      return;
    }
    console.warn('[speech]', event.error);
  };
  rec.onend = () => {
    // Web Speech berhenti sendiri setelah diam — restart selama user masih menekan tombol
    if (state.listening) {
      try { rec.start(); } catch { /* masih berhenti — abaikan */ }
    }
  };
  state.recognition = rec;
  try { rec.start(); } catch (e) { console.error(e); return false; }
  return true;
}

// ─────────────────────────── STT: Whisper via server ───────────────────────────
function pickMime() {
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  for (const c of candidates) {
    if (window.MediaRecorder && MediaRecorder.isTypeSupported(c)) return c;
  }
  return '';
}

function sttHeaders() {
  const h = { 'Content-Type': state.recordingMime || 'audio/webm' };
  h['x-stt-provider'] = settings.stt.provider || 'groq';
  if (settings.stt.apiKey) h['x-api-key'] = settings.stt.apiKey;
  if (settings.stt.baseUrl) h['x-base-url'] = settings.stt.baseUrl;
  if (settings.stt.model) h['x-stt-model'] = settings.stt.model;
  if (settings.lang !== 'auto') h['x-language'] = settings.lang; // whisper: auto-detect bila tidak diisi
  // kirim kamus pengguna → Whisper biasing (prompt)
  const terms = vocab.entries.map(e => e.term).filter(t => t.length <= 40).slice(0, 150).join(',');
  if (terms) h['x-vocab'] = terms;
  return h;
}

async function startWhisper() {
  const mime = pickMime();
  state.recordingMime = mime;
  try { state.mediaRecorder = new MediaRecorder(state.audioStream, mime ? { mimeType: mime } : undefined); }
  catch (e) { toast('MediaRecorder gagal: ' + e.message, 4500); return false; }
  state.mediaChunks = [];
  state.mediaRecorder.ondataavailable = (e) => { if (e.data && e.data.size) state.mediaChunks.push(e.data); };
  state.mediaRecorder.onstop = handleWhisperStop;
  state.mediaRecorder.start(250);
  return true;
}

async function handleWhisperStop() {
  const blob = new Blob(state.mediaChunks, { type: state.recordingMime || 'audio/webm' });
  releaseAudioStream();
  if (blob.size < 1200) { toast('Rekaman terlalu pendek — tidak ada yang bisa ditranskripsi.'); return; }
  setMicStatus('Memproses audio…', true);
  try {
    const buf = await blob.arrayBuffer();
    const resp = await fetch('/api/transcribe', { method: 'POST', headers: sttHeaders(), body: buf });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || ('HTTP ' + resp.status));
    let text = String(data.text || '').trim();
    text = applyVoiceCommands(text);
    state.finalText = (state.finalText && !/\s$/.test(state.finalText) ? state.finalText + ' ' : state.finalText) + text;
    interimLine.textContent = '';
    syncRawFromState();
    updateSttFootnote('Terkirim ke ' + (data.label || 'Whisper') + ' · ' + (data.ms ? Math.round(data.ms) + ' ms' : ''));
    toast('Transkripsi selesai (' + (data.model || '') + ')');
    maybeAutoImprove();
  } catch (err) {
    toast('STT gagal: ' + err.message + ' — cek Pengaturan → Pengenalan Suara', 5200);
    setMicStatus('Gagal memproses', false);
  }
}

// ─────────────────────────── Voice commands (tanda baca ucapan) ───────────────────────────
const VOICE_COMMANDS = [
  [/\b(paragraf baru|new paragraph|new para)\b/gi, '\n\n'],
  [/\b(baris baru|baris berikutnya|new line|newline|enter)\b/gi, '\n'],
  [/\b(titik koma|semicolon)\b/gi, '; '],
  [/\b(titik dua|colon)\b/gi, ': '],
  [/\b(tanda tanya|question mark)\b/gi, '? '],
  [/\b(tanda seru|exclamation mark|exclamation point)\b/gi, '! '],
  [/\b(tanda (kutip )?buka|open quote)\b/gi, '"'],
  [/\b(tanda (kutip )?tutup|close quote)\b/gi, '" '],
  [/\b(buka kurung|open paren(thesis|theses)?)\b/gi, '('],
  [/\b(tutup kurung|close paren(thesis|theses)?)\b/gi, ') '],
  [/\b(titik|full stop|period)\b/gi, '. '],
  [/\b(koma|comma)\b/gi, ', '],
];
function applyVoiceCommands(text) {
  if (!settings.voiceCommands) return text;
  let out = text;
  for (const [re, rep] of VOICE_COMMANDS) out = out.replace(re, rep);
  out = out.replace(/[ \t]{2,}/g, ' ').replace(/\s+([,.;:!?])/g, '$1').replace(/([.!?])\s*/g, '$1 ').trim();
  return out;
}

// ─────────────────────────── Raw text helpers ───────────────────────────
function syncRawFromState() {
  rawDiv.textContent = state.finalText;
  if (state.finalText) rawDiv.scrollTop = rawDiv.scrollHeight;
  updateRawStats();
}
function getRawText() { return rawDiv.innerText.replace(/\u00A0/g, ' ').trim(); }
function updateRawStats() {
  const t = getRawText();
  $('#raw-stats').textContent = countWords(t) + ' kata · ' + t.length + ' karakter';
}
function updateSttFootnote(text) { $('#stt-label').textContent = text; }

rawDiv.addEventListener('input', () => { state.finalText = rawDiv.innerText; updateRawStats(); });

// ─────────────────────────── Recording orchestration ───────────────────────────
async function startListening() {
  if (state.listening) return;
  // minta mic untuk visualizer
  try {
    state.audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    toast('Mikrofon tidak bisa diakses: ' + (err.message || err.name), 5000);
    return;
  }
  setupAnalyser(state.audioStream);

  let ok = true;
  if (settings.stt.mode === 'webspeech') ok = startWebSpeech();
  else ok = await startWhisper();
  if (!ok) { releaseAudioStream(); return; }

  state.listening = true;
  state.timerStart = Date.now();
  startTimer();
  $('#mic-btn').classList.add('recording');
  $('#mic-btn').setAttribute('aria-pressed', 'true');
  $('#mic-icon-on').classList.add('hidden');
  $('#mic-icon-stop').classList.remove('hidden');
  $('#rec-badge').classList.remove('hidden');
  setMicStatus('Mendengarkan…', true);
}

function stopListening() {
  if (!state.listening) return;
  state.listening = false;
  stopTimer();
  if (state.recognition) { try { state.recognition.stop(); } catch {} state.recognition = null; }
  if (state.mediaRecorder && state.mediaRecorder.state !== 'inactive') { try { state.mediaRecorder.stop(); } catch {} }
  else releaseAudioStream();
  $('#mic-btn').classList.remove('recording');
  $('#mic-btn').setAttribute('aria-pressed', 'false');
  $('#mic-icon-on').classList.remove('hidden');
  $('#mic-icon-stop').classList.add('hidden');
  $('#rec-badge').classList.add('hidden');
  setMicStatus('Selesai — klik untuk bicara lagi', false);
  if (settings.stt.mode === 'webspeech') {
    // rapikan hasil final & auto improve
    let text = state.finalText.trim();
    text = applyVoiceCommands(text);
    state.finalText = text;
    syncRawFromState();
    maybeAutoImprove();
  }
}

function toggleMic() { state.listening ? stopListening() : startListening(); }

function setupAnalyser(stream) {
  try {
    state.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const src = state.audioCtx.createMediaStreamSource(stream);
    state.analyser = state.audioCtx.createAnalyser();
    state.analyser.fftSize = 512;
    state.analyser.smoothingTimeConstant = 0.82;
    src.connect(state.analyser);
  } catch (e) { console.warn('analyser gagal', e); }
}
function releaseAudioStream() {
  if (state.audioStream) { state.audioStream.getTracks().forEach(t => t.stop()); state.audioStream = null; }
  if (state.audioCtx) { state.audioCtx.close().catch(() => {}); state.audioCtx = null; }
  state.analyser = null;
}
function setMicStatus(text, busy) {
  $('#mic-hint').textContent = text;
  if (!busy && text.startsWith('Selesai')) { /* biarkan */ }
}
function startTimer() {
  stopTimer();
  const el = $('#mic-timer');
  state.timerInterval = setInterval(() => {
    const s = Math.floor((Date.now() - state.timerStart) / 1000);
    el.textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  }, 250);
}
function stopTimer() { clearInterval(state.timerInterval); }

function maybeAutoImprove() {
  const raw = getRawText();
  if (settings.autoImprove && raw) setTimeout(improveText, 380);
}

// ─────────────────────────── Otak: improve flow ───────────────────────────
function currentBrainPayload() {
  const b = settings.brain;
  if (b.provider === 'llm') {
    return { provider: 'llm', apiKey: b.apiKey || undefined, baseUrl: b.baseUrl || undefined, model: b.model || undefined, name: b.name || undefined };
  }
  return { provider: 'local' };
}

async function improveText(opts) {
  const raw = getRawText();
  if (!raw) { toast('Belum ada teks. Bicara dulu, atau ketik langsung.'); return; }

  const btn = $('#btn-improve');
  btn.disabled = true;
  resultSkeleton.hidden = false;
  resultDiv.classList.add('empty');
  resultDiv.textContent = '';
  brainNotes.hidden = true;
  confidenceWrap.hidden = true;
  warnBanner.hidden = true;
  providerBadge.hidden = true;

  state.lastRaw = raw;
  try {
    const resp = await fetch('/api/improve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: raw, mode: settings.mode, brain: currentBrainPayload(), vocab: vocab.entries.map(({ term, meaning, variants }) => ({ term, meaning, variants })) }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || ('HTTP ' + resp.status));

    state.lastCorrected = data.corrected || '';
    renderResult(data, raw);
    if (!opts || !opts.fromHistory) {
      pushHistory({ raw, corrected: state.lastCorrected, mode: settings.mode, provider: data.provider || 'lokal', confidence: data.confidence });
    }
  } catch (err) {
    warnBanner.hidden = false;
    warnBanner.textContent = 'Gagal menghubungi server otak: ' + err.message;
    toast('Gagal memproses — lihat pesan di panel hasil', 4500);
  } finally {
    btn.disabled = false;
    resultSkeleton.hidden = true;
  }
}

/* Diff kata (LCS) → highlight token baru/berubah */
function diffTokens(a, b) {
  const A = a.trim().split(/\s+/).filter(Boolean), B = b.trim().split(/\s+/).filter(Boolean);
  const n = A.length, m = B.length;
  if (n === 0 || m === 0 || n * m > 2_500_000) return null;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    const Ai = A[i].toLowerCase().replace(/^[^\wÀ-ɏ]+|[^\wÀ-ɏ]+$/g, '');
    for (let j = m - 1; j >= 0; j--) {
      const Bj = B[j].toLowerCase().replace(/^[^\wÀ-ɏ]+|[^\wÀ-ɏ]+$/g, '');
      dp[i][j] = Ai === Bj ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const marks = new Array(m).fill(true);
  let i = 0, j = 0;
  while (i < n && j < m) {
    const Ai = A[i].toLowerCase().replace(/^[^\wÀ-ɏ]+|[^\wÀ-ɏ]+$/g, '');
    const Bj = B[j].toLowerCase().replace(/^[^\wÀ-ɏ]+|[^\wÀ-ɏ]+$/g, '');
    if (Ai === Bj) { marks[j] = false; i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return marks;
}

function renderCorrectedWithDiff(raw, corrected) {
  const marks = diffTokens(raw, corrected);
  const words = corrected.split(/(\s+)/); // simpan spasi/newline
  if (!marks) return escapeHTML(corrected).replace(/\n/g, '<br>');
  let wi = 0, html = '';
  for (const tok of words) {
    if (/^\s+$/.test(tok)) { html += tok.replace(/\n/g, '<br>'); continue; }
    const changed = marks[wi] || false;
    wi++;
    html += changed ? '<mark class="diff">' + escapeHTML(tok) + '</mark>' : escapeHTML(tok);
  }
  return html;
}

function renderResult(data, raw) {
  const corrected = data.corrected || '';
  resultDiv.classList.toggle('empty', !corrected);
  // mode poin → render bullet
  if (settings.mode === 'poin' && /^\s*[-•\d]/m.test(corrected)) {
    resultDiv.innerHTML = corrected
      .split(/\n+/).map(l => l.trim()).filter(Boolean)
      .map(l => {
        const clean = l.replace(/^[-•]\s*/, '').replace(/^\d+[.)]\s*/, '');
        return '<div class="poin-line"><span class="poin-dot">•</span><span>' + escapeHTML(clean) + '</span></div>';
      }).join('');
  } else {
    resultDiv.innerHTML = renderCorrectedWithDiff(raw, corrected);
  }

  if (data.warning) { warnBanner.hidden = false; warnBanner.textContent = data.warning; }

  // auto-tandai segmen yang AI tandai sebagai kurang jelas
  autoFlagUnclearSegments(corrected);

  // notes
  if (Array.isArray(data.notes) && data.notes.length) {
    brainNotes.hidden = false;
    brainNotesList.innerHTML = data.notes.map(n => '<li>' + escapeHTML(n) + '</li>').join('');
  } else brainNotes.hidden = true;

  // confidence
  if (typeof data.confidence === 'number') {
    confidenceWrap.hidden = false;
    confidenceFill.style.width = clamp(data.confidence, 0, 100) + '%';
    confidenceValue.textContent = Math.round(data.confidence) + '%';
    confidenceFill.style.background = data.confidence >= 80 ? 'linear-gradient(90deg,#34d399,#22d3ee)'
      : data.confidence >= 60 ? 'linear-gradient(90deg,#fbbf24,#f59e0b)'
      : 'linear-gradient(90deg,#fb7185,#f43f5e)';
  }

  // provider badge
  providerBadge.hidden = false;
  providerBadge.textContent = data.provider === 'llm' ? (data.label || 'LLM') : 'Otak Lokal';
  providerBadge.title = data.provider === 'llm' ? ('Model: ' + (data.model || '?') + (data.ms ? ' · ' + Math.round(data.ms) + ' ms' : '')) : ('Korektor kontekstual offline · ' + (data.ms != null ? data.ms + ' ms' : ''));

  const words = countWords(corrected);
  const readMin = Math.max(1, Math.round(words / 210));
  $('#result-stats').textContent = words + ' kata · ' + corrected.length + ' karakter · baca ~' + readMin + ' mnt';
}

// ─────────────────────────── History ───────────────────────────
function pushHistory(item) {
  history.unshift({ id: Date.now() + '-' + Math.floor(Math.random() * 1e6), ts: Date.now(), ...item });
  history = history.slice(0, 30);
  saveHistory();
  renderHistory();
}
function renderHistory() {
  const list = $('#history-list');
  const empty = $('#history-empty');
  list.innerHTML = '';
  empty.style.display = history.length ? 'none' : 'block';
  for (const item of history) {
    const btn = document.createElement('button');
    btn.className = 'history-item';
    const time = new Date(item.ts);
    const timeStr = time.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) +
      ' · ' + time.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
    btn.innerHTML =
      '<span class="history-item-top"><span class="history-time">' + escapeHTML(timeStr) + '</span>' +
      '<span class="history-mode">' + escapeHTML(item.mode || 'rapi') + '</span></span>' +
      '<span class="history-snippet">' + escapeHTML(item.corrected || '') + '</span>' +
      '<span class="history-item-actions">' +
      '<span class="mini-btn" data-act="copy">Salin</span>' +
      '<span class="mini-btn danger" data-act="delete">Hapus</span>' +
      '</span>';
    btn.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'copy') { e.stopPropagation(); copyText(item.corrected); return; }
      if (act === 'delete') { e.stopPropagation(); history = history.filter(h => h.id !== item.id); saveHistory(); renderHistory(); return; }
      // muat kembali ke studio
      state.finalText = item.raw;
      syncRawFromState();
      state.lastRaw = item.raw; state.lastCorrected = item.corrected;
      settings.mode = item.mode || settings.mode;
      saveSettings(); renderModes();
      improveText({ fromHistory: true });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    list.appendChild(btn);
  }
}

// ─────────────────────────── Mode list (rail) ───────────────────────────
function renderModes() {
  const wrap = $('#mode-list');
  wrap.innerHTML = MODES.map(m =>
    '<button class="mode-option' + (m.id === settings.mode ? ' active' : '') + '" role="radio" aria-checked="' + (m.id === settings.mode) + '" data-mode="' + m.id + '">' +
    '<span class="mode-emoji">' + m.emoji + '</span>' +
    '<span><strong>' + m.name + '</strong><span>' + m.desc + '</span></span></button>'
  ).join('');
}
$('#mode-list').addEventListener('click', (e) => {
  const opt = e.target.closest('.mode-option');
  if (!opt) return;
  settings.mode = opt.dataset.mode;
  saveSettings(); renderModes();
});

// ─────────────────────────── Status pills ───────────────────────────
let serverHealth = null;
function refreshPills() {
  const sttPill = $('#pill-stt'), brainPill = $('#pill-brain');
  // STT
  let sttText = 'Web Speech', sttOk = true;
  if (settings.stt.mode === 'whisper') {
    const label = STT_LABELS[settings.stt.provider] || 'Whisper';
    const hasKey = Boolean(settings.stt.apiKey) || Boolean(serverHealth?.serverKeys?.[settings.stt.provider]) || (serverHealth?.serverKeys?.openai && settings.stt.provider === 'openai');
    sttText = label;
    sttOk = Boolean(hasKey) || settings.stt.provider === 'custom';
  } else {
    sttOk = Boolean(SpeechRecognitionImpl);
    sttText = SpeechRecognitionImpl ? 'Web Speech' : 'Web Speech (tak didukung)';
  }
  $('#pill-stt-text').textContent = sttText;
  sttPill.querySelector('.dot').className = 'dot ' + (sttOk ? 'dot-green' : 'dot-amber');
  // Brain
  let brainText = 'Otak Lokal';
  if (settings.brain.provider === 'llm') brainText = settings.brain.name || 'LLM';
  $('#pill-brain-text').textContent = brainText;
  brainPill.querySelector('.dot').className = 'dot dot-violet';
  // footnote kiri-bawah panel mentah
  updateSttFootnote(settings.stt.mode === 'webspeech'
    ? 'Web Speech API (browser) · ' + webSpeechLang()
    : (STT_LABELS[settings.stt.provider] || 'Whisper') + (settings.lang === 'auto' ? ' · deteksi bahasa otomatis' : ' · paksa ' + settings.lang.toUpperCase()));
}

// ─────────────────────────── Settings modal ───────────────────────────
const modal = $('#settings-modal');
function openSettings() { fillSettingsForm(); modal.hidden = false; document.body.style.overflow = 'hidden'; }
function closeSettings() { modal.hidden = true; document.body.style.overflow = ''; }

function fillSettingsForm() {
  $('#toggle-voice-commands').checked = settings.voiceCommands;
  $('#toggle-auto-improve').checked = settings.autoImprove;
  $$('input[name="stt-mode"]').forEach(r => { r.checked = r.value === settings.stt.mode; });
  $$('input[name="brain-mode"]').forEach(r => { r.checked = r.value === settings.brain.provider; });
  $('#stt-provider').value = settings.stt.provider;
  $('#stt-api-key').value = settings.stt.apiKey;
  $('#stt-base-url').value = settings.stt.baseUrl;
  $('#stt-model').value = settings.stt.model;
  $('#brain-name').value = settings.brain.name;
  $('#brain-base-url').value = settings.brain.baseUrl;
  $('#brain-model').value = settings.brain.model;
  $('#brain-api-key').value = settings.brain.apiKey;
  syncSettingsVisibility();
}
function syncSettingsVisibility() {
  $('#stt-api-fields').hidden = settings.stt.mode !== 'whisper';
  $('#stt-custom-row').hidden = settings.stt.provider !== 'custom';
  $('#brain-api-fields').hidden = settings.brain.provider !== 'llm';
}

$('#btn-settings').addEventListener('click', openSettings);
$('#btn-close-settings').addEventListener('click', closeSettings);
modal.addEventListener('click', (e) => { if (e.target === modal) closeSettings(); });

$('#stt-mode-cards').addEventListener('change', (e) => { settings.stt.mode = e.target.value; saveSettings(); syncSettingsVisibility(); refreshPills(); });
$('#brain-mode-cards').addEventListener('change', (e) => { settings.brain.provider = e.target.value; saveSettings(); syncSettingsVisibility(); refreshPills(); });
$('#stt-provider').addEventListener('change', (e) => { settings.stt.provider = e.target.value; saveSettings(); syncSettingsVisibility(); refreshPills(); });

const bindInput = (id, fn) => $(id).addEventListener('input', (e) => { fn(e.target.value); saveSettings(); refreshPills(); });
bindInput('#stt-api-key', v => settings.stt.apiKey = v.trim());
bindInput('#stt-base-url', v => settings.stt.baseUrl = v.trim());
bindInput('#stt-model', v => settings.stt.model = v.trim());
bindInput('#brain-name', v => settings.brain.name = v.trim());
bindInput('#brain-base-url', v => settings.brain.baseUrl = v.trim());
bindInput('#brain-model', v => settings.brain.model = v.trim());
bindInput('#brain-api-key', v => settings.brain.apiKey = v.trim());

$$('#brain-presets .chip-btn').forEach(btn => btn.addEventListener('click', () => {
  settings.brain.baseUrl = btn.dataset.base;
  settings.brain.model = btn.dataset.model;
  settings.brain.name = btn.dataset.name;
  $('#brain-base-url').value = btn.dataset.base;
  $('#brain-model').value = btn.dataset.model;
  $('#brain-name').value = btn.dataset.name;
  saveSettings(); refreshPills();
  toast('Preset diterapkan: ' + btn.dataset.name);
}));

$('#toggle-voice-commands').addEventListener('change', (e) => { settings.voiceCommands = e.target.checked; saveSettings(); });
$('#toggle-auto-improve').addEventListener('change', (e) => { settings.autoImprove = e.target.checked; saveSettings(); });

$('#btn-test-brain').addEventListener('click', async () => {
  const out = $('#test-brain-result');
  out.textContent = 'Menguji…'; out.className = 'test-result';
  try {
    const resp = await fetch('/api/test-brain', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ brain: currentBrainPayload() }),
    });
    const data = await resp.json();
    if (resp.ok && data.ok) { out.textContent = '✓ Berhasil (' + data.ms + ' ms) — “' + String(data.sample).slice(0, 90) + '”'; out.className = 'test-result ok'; }
    else { out.textContent = '✗ ' + (data.error || 'Gagal'); out.className = 'test-result fail'; }
  } catch (err) { out.textContent = '✗ ' + err.message; out.className = 'test-result fail'; }
});

$('#btn-wipe-keys').addEventListener('click', () => {
  settings.stt.apiKey = ''; settings.brain.apiKey = '';
  $('#stt-api-key').value = ''; $('#brain-api-key').value = '';
  saveSettings(); refreshPills();
  toast('API key tersimpan dihapus dari browser ini');
});

// ─────────────────────────── Buttons & shortcuts ───────────────────────────
$('#mic-btn').addEventListener('click', toggleMic);
$('#btn-improve').addEventListener('click', improveText);
$('#btn-clear').addEventListener('click', () => {
  state.finalText = ''; state.interim = '';
  rawDiv.textContent = ''; interimLine.textContent = '';
  resultDiv.textContent = ''; resultDiv.classList.add('empty');
  brainNotes.hidden = true; confidenceWrap.hidden = true; providerBadge.hidden = true; warnBanner.hidden = true;
  $('#result-stats').textContent = '0 kata';
  updateRawStats();
});
$('#btn-copy-raw').addEventListener('click', () => copyText(getRawText()));
$('#btn-copy-result').addEventListener('click', () => copyText(state.lastCorrected || resultDiv.innerText));
$('#btn-download').addEventListener('click', () => {
  const t = state.lastCorrected || resultDiv.innerText;
  if (!t.trim()) return toast('Belum ada hasil untuk diunduh');
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  downloadText('suarateks-' + stamp + '.txt', t);
  toast('Diunduh sebagai .txt');
});
$('#btn-clear-history').addEventListener('click', () => { history = []; saveHistory(); renderHistory(); toast('Riwayat dihapus'); });

$('#seg-language').addEventListener('click', (e) => {
  const btn = e.target.closest('.seg'); if (!btn) return;
  settings.lang = btn.dataset.lang; saveSettings();
  $$('#seg-language .seg').forEach(s => { const on = s.dataset.lang === settings.lang; s.classList.toggle('active', on); s.setAttribute('aria-checked', String(on)); });
  refreshPills();
});

function isEditableTarget(el) {
  return el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (!vocabModal.hidden) { closeVocab(); return; } if (!modal.hidden) { closeSettings(); return; } }
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'K' || e.key === 'k')) { e.preventDefault(); flagSelection(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); improveText(); return; }
  if (e.code === 'Space' && !isEditableTarget(e.target) && modal.hidden) { e.preventDefault(); toggleMic(); }
});


// ─────────────────────────── Contoh dikte ───────────────────────────
const SAMPLES = [
  'eee jadi gini tim hari ini kita ada demo ke client jam 10 pagi terus gue udah push fix nya ke git hub tapi blm sempat test di staging krn servernya down kemarin',
  'um so basically the api is done but idk if we can deploy it today because the database migration hasnt been reviewed yet you know',
  'rencana besok standup jam 9 lalu coding fitur invoice terus kita meeting sama finance soal budget nah habis itu lanjut aja kerjain yang prioritas',
  'halo bu saya mau konfirmasi pengiriman barangnya apakah sudah dikirim karena kemarin saya sempat bertanya tapi belum ada balasan terima kasih',
];
document.addEventListener('DOMContentLoaded', () => {});
let sampleIdx = 0;
const sampleBtn = $('#btn-sample');
if (sampleBtn) sampleBtn.addEventListener('click', () => {
  state.finalText = SAMPLES[sampleIdx % SAMPLES.length];
  sampleIdx++;
  syncRawFromState();
  improveText();
});

// ─────────────────────────── Init ───────────────────────────
(function init() {
  resizeCanvas();
  requestAnimationFrame(drawWave);
  renderModes();
  renderHistory();
  updateRawStats();
  // sinkronkan UI bahasa
  $$('#seg-language .seg').forEach(s => { const on = s.dataset.lang === settings.lang; s.classList.toggle('active', on); s.setAttribute('aria-checked', String(on)); });
  $('#toggle-voice-commands').checked = settings.voiceCommands;
  $('#toggle-auto-improve').checked = settings.autoImprove;
  fetch('/api/health').then(r => r.json()).then(h => { serverHealth = h; refreshPills(); }).catch(() => refreshPills());
  refreshPills();
  if (!SpeechRecognitionImpl) {
    toast('Browser ini tidak punya Web Speech — untuk STT gratis, gunakan Chrome/Edge, atau Whisper API (Pengaturan).', 6000);
  }
})();

// ═══════════════════════════════════════════════════════════════
//  Kosakata Saya — tandai, review, ajarkan ke otak (ala Wispr Flow)
// ═══════════════════════════════════════════════════════════════
const VOCAB_KEY = 'suarateks.vocab.v1';

function loadVocab() {
  try {
    const v = JSON.parse(localStorage.getItem(VOCAB_KEY) || 'null');
    if (v && Array.isArray(v.entries)) return { entries: v.entries, pending: Array.isArray(v.pending) ? v.pending : [] };
  } catch { /* rusak → mulai kosong */ }
  return { entries: [], pending: [] };
}
let vocab = loadVocab();
function saveVocab() {
  try { localStorage.setItem(VOCAB_KEY, JSON.stringify(vocab)); } catch { toast('Kuota localStorage penuh — ekspor kamus dulu (JSON)'); }
}
const normTerm = (t) => String(t).trim().toLowerCase();
const vocabKeySet = () => new Set([...vocab.entries, ...vocab.pending].map(e => normTerm(e.term)));

/** Tambah ke antrean review. Kembalikan true bila benar-benar ditambahkan. */
function addPendingVocab(term, source) {
  const t = String(term || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  if (!t) return false;
  if (vocabKeySet().has(normTerm(t))) return false;
  vocab.pending.unshift({ id: Date.now() + '-' + Math.random().toString(36).slice(2, 8), term: t, source: source || 'manual', addedAt: Date.now() });
  saveVocab();
  refreshVocabUI();
  return true;
}

/** Gabung daftar entri ke kamus (dedupe per term). Return jumlah ditambahkan. */
function addEntriesToDict(list, source) {
  const known = vocabKeySet();
  let added = 0;
  for (const raw of list || []) {
    const term = String(raw?.term || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    if (!term) continue;
    const key = normTerm(term);
    if (known.has(key)) continue;
    known.add(key);
    const variants = Array.isArray(raw?.variants) ? raw.variants.map(v => String(v).trim()).filter(Boolean).slice(0, 8) : [];
    vocab.entries.push({
      id: Date.now() + '-' + Math.random().toString(36).slice(2, 8),
      term, meaning: String(raw?.meaning || '').trim().slice(0, 200), variants,
      source: raw?.source || source || 'manual', addedAt: Date.now(),
    });
    added++;
  }
  saveVocab();
  refreshVocabUI();
  return added;
}

// ─── Referensi elemen vocab ───
const vocabModal = $('#vocab-modal');
const reviewList = $('#review-list');
const reviewEmpty = $('#review-empty');
const dictList = $('#dict-list');
const dictEmpty = $('#dict-empty');
const dictSearch = $('#dict-search');

function openVocab() { refreshVocabUI(); vocabModal.hidden = false; document.body.style.overflow = 'hidden'; }
function closeVocab() { vocabModal.hidden = true; document.body.style.overflow = ''; }

// ─── Tandai seleksi teks ───
function flagSelection() {
  const sel = window.getSelection();
  const t = sel ? sel.toString().trim() : '';
  if (!t) { toast('Blok kata di teks dulu (klik & seret), lalu klik ⚑ Tandai.'); return; }
  const clean = t.replace(/\s+/g, ' ');
  if (clean.length > 80) { toast('Terlalu panjang — tandai satu istilah saja (maks 80 karakter).'); return; }
  const added = addPendingVocab(clean, 'manual');
  toast(added ? ('⚑ Ditandai: “' + clean + '” — isi artinya di 📖 Kosakata') : ('“' + clean + '” sudah ada di kamus atau antrean review'));
}

// ─── Render antrean review ───
const SOURCE_LABEL = { manual: 'dari seleksi', asr: 'deteksi AI', llm: 'deteksi AI' };
function renderReview() {
  reviewList.innerHTML = '';
  reviewEmpty.style.display = vocab.pending.length ? 'none' : 'block';
  for (const item of vocab.pending) {
    const row = document.createElement('div');
    row.className = 'review-item';
    row.dataset.id = item.id;
    row.innerHTML =
      '<div class="review-term"><span>' + escapeHTML(item.term) + '</span><span class="review-src">' + escapeHTML(SOURCE_LABEL[item.source] || 'manual') + '</span></div>' +
      '<input type="text" class="rv-meaning" placeholder="Tulis arti singkat… (mis. \u201Csuku hasil kali semua literal\u201D)" aria-label="Arti">' +
      '<input type="text" class="rv-variants" placeholder="Varian salah dengar, pisah koma — opsional (mis. min term, min-terms)" aria-label="Varian ASR">' +
      '<div class="review-actions"><button class="btn-secondary rv-save">Simpan ke Kamus</button><button class="mini-btn danger rv-discard">Buang</button></div>';
    row.querySelector('.rv-save').addEventListener('click', () => {
      const meaning = row.querySelector('.rv-meaning').value.trim();
      const variants = row.querySelector('.rv-variants').value.split(',').map(v => v.trim()).filter(Boolean).slice(0, 8);
      vocab.entries.push({ id: item.id, term: item.term, meaning, variants, source: item.source, addedAt: Date.now() });
      vocab.pending = vocab.pending.filter(p => p.id !== item.id);
      saveVocab(); refreshVocabUI();
      toast('✓ “' + item.term + '” tersimpan di kamus');
    });
    row.querySelector('.rv-discard').addEventListener('click', () => {
      vocab.pending = vocab.pending.filter(p => p.id !== item.id);
      saveVocab(); refreshVocabUI();
    });
    reviewList.appendChild(row);
  }
}

// ─── Render kamus ───
function renderDict() {
  const q = (dictSearch?.value || '').trim().toLowerCase();
  const items = vocab.entries.filter(e => !q || e.term.toLowerCase().includes(q) || (e.meaning || '').toLowerCase().includes(q));
  dictList.innerHTML = '';
  dictEmpty.style.display = vocab.entries.length ? 'none' : 'block';
  dictSearch.style.opacity = vocab.entries.length ? '1' : '0.6';
  for (const e of items) {
    const row = document.createElement('div');
    row.className = 'dict-item';
    row.innerHTML =
      '<div class="dict-main"><strong>' + escapeHTML(e.term) + '</strong>' +
      (e.meaning ? '<span>' + escapeHTML(e.meaning) + '</span>' : '<span class="dict-no-meaning">arti belum diisi</span>') +
      (e.variants && e.variants.length ? '<small>varian: ' + escapeHTML(e.variants.join(', ')) + '</small>' : '') +
      '</div>' +
      '<button class="mini-btn danger dict-del">Hapus</button>';
    row.querySelector('.dict-del').addEventListener('click', () => {
      vocab.entries = vocab.entries.filter(x => x.id !== e.id);
      saveVocab(); refreshVocabUI();
    });
    dictList.appendChild(row);
  }
  $('#dict-count').textContent = vocab.entries.length + ' istilah tersimpan';
}

// ─── Sinkronisasi seluruh UI vocab ───
function refreshVocabUI() {
  const total = vocab.entries.length, review = vocab.pending.length;
  $('#vocab-total').textContent = total;
  const badge = $('#vocab-review-badge');
  badge.hidden = review === 0;
  badge.textContent = review;
  $('#tab-count-review').textContent = review;
  $('#tab-count-dict').textContent = total;
  renderReview();
  renderDict();
}

// ─── Event: buka/tutup, tabs ───
$('#btn-open-vocab').addEventListener('click', openVocab);
$('#btn-close-vocab').addEventListener('click', closeVocab);
vocabModal.addEventListener('click', (e) => { if (e.target === vocabModal) closeVocab(); });
$$('.vocab-tab').forEach(tab => tab.addEventListener('click', () => {
  $$('.vocab-tab').forEach(t => { const on = t === tab; t.classList.toggle('active', on); t.setAttribute('aria-selected', String(on)); });
  $('#pane-review').hidden = tab.dataset.tab !== 'review';
  $('#pane-dict').hidden = tab.dataset.tab !== 'dict';
  $('#pane-pack').hidden = tab.dataset.tab !== 'pack';
}));
$('#btn-flag-raw').addEventListener('mousedown', (e) => e.preventDefault());
$('#btn-flag-result').addEventListener('mousedown', (e) => e.preventDefault());
$('#btn-flag-raw').addEventListener('click', flagSelection);
$('#btn-flag-result').addEventListener('click', flagSelection);
// segarkan badge kamus saat pertama load
refreshVocabUI();
dictSearch.addEventListener('input', renderDict);

// ─── Impor paket CS Degree ───
$('#btn-import-cs-pack').addEventListener('click', async () => {
  const btn = $('#btn-import-cs-pack');
  btn.disabled = true;
  try {
    const resp = await fetch('/api/vocab/pack');
    const pack = await resp.json();
    const added = addEntriesToDict(pack.entries, 'cs-pack');
    toast(added > 0 ? ('🎓 Paket CS Degree dimuat: ' + added + ' istilah baru di kamusmu') : 'Paket CS Degree sudah ada di kamusmu');
  } catch (err) {
    toast('Gagal memuat paket: ' + err.message);
  } finally { btn.disabled = false; }
});
$('#btn-download-pack').addEventListener('click', async () => {
  try {
    const resp = await fetch('/api/vocab/pack');
    const pack = await resp.json();
    const blob = new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'suarateks-cs-degree-pack.json';
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  } catch (err) { toast('Gagal mengunduh paket: ' + err.message); }
});

// ─── Ekspor / impor kamus pengguna ───
$('#btn-export-vocab').addEventListener('click', () => {
  if (!vocab.entries.length) return toast('Kamus masih kosong');
  const data = { app: 'suarateks-vocab', version: 1, exportedAt: new Date().toISOString(), entries: vocab.entries };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'suarateks-kamus-' + new Date().toISOString().slice(0, 10) + '.json';
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
  toast('Kamus diekspor (' + vocab.entries.length + ' istilah)');
});
$('#btn-import-vocab').addEventListener('click', () => $('#import-vocab-file').click());
$('#import-vocab-file').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const entries = Array.isArray(data) ? data : data.entries;
    if (!Array.isArray(entries)) throw new Error('format tidak dikenal — butuh array "entries"');
    const added = addEntriesToDict(entries, 'import');
    toast('Kamus diimpor: ' + added + ' istilah baru (' + (entries.length - added) + ' duplikat dilewati)');
  } catch (err) { toast('Impor gagal: ' + err.message); }
});
$('#btn-clear-vocab').addEventListener('click', () => {
  if (!window.confirm('Hapus SEMUA kosakata di kamus (' + vocab.entries.length + ' istilah)? Antrean review ikut dihapus.')) return;
  vocab = { entries: [], pending: [] };
  saveVocab(); refreshVocabUI();
  toast('Kamus dikosongkan');
});

// ─── Auto-tandai segmen [kurang jelas] hasil AI ───
function autoFlagUnclearSegments(corrected) {
  const matches = String(corrected || '').match(/\[kurang jelas[^\]]*\]/gi) || [];
  let added = 0;
  for (const m of new Set(matches)) {
    const term = m.replace(/^\[kurang jelas:?\s*/i, '').replace(/\]$/, '').trim();
    if (addPendingVocabSilent(term || m)) added++;
  }
  if (added > 0) toast('⚑ ' + added + ' istilah ditandai otomatis dari hasil AI — lihat 📖 Kosakata');
}
function addPendingVocabSilent(term) {
  const t = String(term || '').trim();
  if (!t || t.length > 80) return false;
  if (vocabKeySet().has(normTerm(t))) return false;
  vocab.pending.unshift({ id: Date.now() + '-' + Math.random().toString(36).slice(2, 8), term: t, source: 'asr', addedAt: Date.now() });
  saveVocab(); refreshVocabUI();
  return true;
}
