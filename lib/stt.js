'use strict';
/**
 * STT proxy — meneruskan audio ke penyedia Whisper (OpenAI / Groq / endpoint
 * OpenAI-compatible milik sendiri). Server tidak menyimpan audio maupun key.
 */

const PROVIDERS = {
  openai: {
    label: 'OpenAI Whisper',
    url: 'https://api.openai.com/v1/audio/transcriptions',
    defaultModel: 'gpt-4o-transcribe',
    envKey: 'OPENAI_API_KEY',
  },
  groq: {
    label: 'Groq Whisper',
    url: 'https://api.groq.com/openai/v1/audio/transcriptions',
    defaultModel: 'whisper-large-v3-turbo',
    envKey: 'GROQ_API_KEY',
  },
};

const TECH_PROMPT =
  'Transkrip percakapan bilingual Indonesia–Inggris, termasuk slang gaul ' +
  'sehari-hari dan istilah teknis (API, deploy, backend, Figma, GitHub, ' +
  'minterm, maxterm, Karnaugh map, boolean, DNF, CNF).';
const CS_PROMPT_FALLBACK = 'minterm, maxterm, Karnaugh map, boolean, De Morgan, DNF, CNF, Big-O, BFS, DFS, Dijkstra, ACID, BCNF, deadlock, mutex, semaphore, overfitting, backpropagation, fine-tuning.';

/**
 * @param {{buffer: Buffer, mime?: string, fileName?: string}} audio
 * @param {{provider?: string, apiKey?: string|null, baseUrl?: string|null, model?: string|null, language?: string|null, vocab?: string[]}} opts
 */
async function transcribe(audio, opts = {}) {
  const t0 = Date.now();
  const type = opts.provider || 'openai';
  const preset = PROVIDERS[type];

  const apiKey = opts.apiKey || (preset ? process.env[preset.envKey] : null) || process.env.OPENAI_API_KEY || null;
  if (!apiKey && type !== 'custom') {
    const err = new Error('API key untuk STT belum diisi. Isi di Pengaturan → Pengenalan Suara, atau set env ' + (preset ? preset.envKey : 'OPENAI_API_KEY'));
    err.status = 400; err.code = 'NO_STT_KEY';
    throw err;
  }

  const base = opts.baseUrl ? opts.baseUrl.replace(/\/+$/, '') : null;
  const url = type === 'custom'
    ? (base ? base + '/audio/transcriptions' : null)
    : (base || preset.url);
  if (!url) {
    const err = new Error('Base URL untuk STT custom belum diisi (mis. http://localhost:8080/v1).');
    err.status = 400; err.code = 'NO_BASE_URL';
    throw err;
  }

  const model = opts.model || (preset ? preset.defaultModel : 'whisper-1');

  // Whisper prompt: prompt bawaan + kosakata CS + kamus pengguna (biasing)
  let prompt = TECH_PROMPT + ' Istilah CS: ' + CS_PROMPT_FALLBACK;
  if (Array.isArray(opts.vocab) && opts.vocab.length) {
    const terms = opts.vocab.map(t => String(t).trim()).filter(Boolean).slice(0, 150);
    if (terms.length) prompt += ' Kosakata pengguna: ' + terms.join(', ') + '.';
  }
  prompt = prompt.slice(0, 1100);

  const fd = new FormData();
  const blob = new Blob([audio.buffer], { type: audio.mime || 'audio/webm' });
  fd.append('file', blob, audio.fileName || 'audio.webm');
  fd.append('model', model);
  fd.append('response_format', 'json');
  fd.append('temperature', '0');
  fd.append('prompt', prompt);
  if (opts.language && opts.language !== 'auto') {
    fd.append('language', opts.language); // 'id' | 'en'
  }

  const headers = {};
  if (apiKey) headers.Authorization = 'Bearer ' + apiKey;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 60_000);
  let res;
  try {
    res = await fetch(url, { method: 'POST', headers, body: fd, signal: ctrl.signal });
  } catch (e) {
    const err = new Error(e.name === 'AbortError'
      ? 'STT timeout (60 detik) — coba audio lebih pendek atau periksa koneksi.'
      : 'Gagal menghubungi STT: ' + e.message);
    err.status = 502; err.code = 'STT_NETWORK';
    throw err;
  } finally {
    clearTimeout(timer);
  }

  const rawText = await res.text();
  let data = null;
  try { data = JSON.parse(rawText); } catch { /* non-JSON */ }

  if (!res.ok) {
    const msg = (data && (data.error?.message || data.message)) || rawText.slice(0, 300) || ('HTTP ' + res.status);
    const err = new Error('STT error (' + res.status + '): ' + msg);
    err.status = res.status === 401 ? 401 : 502;
    err.code = 'STT_UPSTREAM';
    throw err;
  }

  const text = data && (data.text || data.transcript) ? String(data.text || data.transcript).trim() : '';
  if (!text) {
    const err = new Error('STT mengembalikan teks kosong — audio mungkin hening atau format tidak didukung.');
    err.status = 422; err.code = 'STT_EMPTY';
    throw err;
  }

  return {
    text,
    model,
    provider: type,
    label: preset ? preset.label : 'Custom (' + (base || 'openai-compatible') + ')',
    ms: Date.now() - t0,
  };
}

module.exports = { transcribe, PROVIDERS };
