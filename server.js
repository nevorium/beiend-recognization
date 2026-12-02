'use strict';
/**
 * SuaraTeks — server utama.
 * Menyajikan frontend statis + API: /api/health, /api/improve, /api/transcribe, /api/test-brain.
 * API key TIDAK PERNAH disimpan server — hanya env atau pass-through per-request dari browser.
 */
const path = require('path');
const express = require('express');
const { improveLocal } = require('./lib/brain');
const { improveWithLLM } = require('./lib/llm');
const { transcribe } = require('./lib/stt');
const { CS_ENTRIES } = require('./lib/cs-vocab');
const { sanitizeVocab } = require('./lib/vocab');

const app = express();
const PORT = Number(process.env.PORT) || 8787;
const MAX_TEXT = 20_000;

app.disable('x-powered-by');

// Security headers ringan (tanpa dependency)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});

app.use(express.static(path.join(__dirname, 'public'), {
  maxAge: 0,
  setHeaders(res, file) {
    if (/\.(html|js|css)$/.test(file)) res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  },
}));

const json = express.json({ limit: '1mb' });
const rawAudio = express.raw({ type: ['audio/*', 'application/octet-stream', 'video/webm'], limit: '25mb' });

const MODES = ['rapi', 'formal', 'profesional', 'ringkas', 'poin'];

// ── Health & kapabilitas ─────────────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    name: 'SuaraTeks',
    version: '1.0.0',
    time: new Date().toISOString(),
    serverKeys: {
      openai: Boolean(process.env.OPENAI_API_KEY),
      groq: Boolean(process.env.GROQ_API_KEY),
      llm: Boolean(process.env.LLM_API_KEY),
      llmBaseUrl: process.env.LLM_BASE_URL || null,
    },
  });
});

// ── Otak: perbaiki teks ──────────────────────────────────────────────────────
app.post('/api/improve', json, async (req, res) => {
  try {
    const { text, mode = 'rapi', brain = {} } = req.body || {};
    const vocab = sanitizeVocab(req.body && req.body.vocab);
    if (typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ error: 'Teks kosong.' });
    }
    if (text.length > MAX_TEXT) {
      return res.status(413).json({ error: `Teks terlalu panjang (maks ${MAX_TEXT} karakter).` });
    }
    const safeMode = MODES.includes(mode) ? mode : 'rapi';
    const provider = brain.provider === 'llm' ? 'llm' : 'local';

    if (provider === 'local') {
      return res.json(improveLocal(text, { mode: safeMode, vocab }));
    }

    // provider LLM — coba, fallback ke lokal bila gagal (dengan peringatan)
    try {
      const out = await improveWithLLM({
        text,
        mode: safeMode,
        config: { apiKey: brain.apiKey, baseUrl: brain.baseUrl, model: brain.model, name: brain.name },
        vocab,
      });
      return res.json({ ...out, mode: safeMode });
    } catch (err) {
      const fallback = improveLocal(text, { mode: safeMode, vocab });
      return res.json({
        ...fallback,
        provider: 'lokal',
        fallbackFrom: 'llm',
        warning: 'Otak LLM gagal (' + (err.message || 'error') + '). Hasil di bawah dibuat oleh otak lokal.',
      });
    }
  } catch (err) {
    console.error('[improve]', err);
    res.status(500).json({ error: 'Gagal memproses teks.' });
  }
});

// ── Uji koneksi otak LLM ────────────────────────────────────────────────────
app.post('/api/test-brain', json, async (req, res) => {
  const { brain = {} } = req.body || {};
  const t0 = Date.now();
  try {
    const out = await improveWithLLM({
      text: 'um gue tadi udah ngirim report nya ke email tim tapi blm dibales',
      mode: 'rapi',
      config: { apiKey: brain.apiKey, baseUrl: brain.baseUrl, model: brain.model, name: brain.name },
    });
    res.json({ ok: true, ms: Date.now() - t0, sample: out.corrected, model: out.model, label: out.label });
  } catch (err) {
    res.status(err.status || 502).json({ ok: false, error: err.message || 'Koneksi LLM gagal.' });
  }
});

// ── STT: transkripsi audio (upload) ─────────────────────────────────────────
app.post('/api/transcribe', rawAudio, async (req, res) => {
  try {
    if (!req.body || !Buffer.isBuffer(req.body) || req.body.length === 0) {
      return res.status(400).json({ error: 'Audio kosong — tidak ada yang bisa ditranskripsi.' });
    }
    const provider = req.header('x-stt-provider') || 'openai';
    const out = await transcribe(
      { buffer: req.body, mime: req.header('content-type') || 'audio/webm', fileName: 'rekaman.webm' },
      {
        provider,
        apiKey: req.header('x-api-key') || null,
        vocab: (req.header('x-vocab') || '').split(',').map(t => t.trim()).filter(Boolean).slice(0, 150),
        baseUrl: req.header('x-base-url') || null,
        model: req.header('x-stt-model') || null,
        language: req.header('x-language') || null,
      },
    );
    res.json(out);
  } catch (err) {
    console.error('[transcribe]', err.message);
    res.status(err.status || 502).json({ error: err.message || 'Transkripsi gagal.', code: err.code || 'STT_ERROR' });
  }
});

// ── Paket kosakata CS Degree (untuk diimpor ke kamus personal) ─────────────
app.get('/api/vocab/pack', (req, res) => {
  res.json({
    name: 'CS Degree — Ilmu Komputer & Matematika Diskrit',
    description: '±257 istilah inti CS degree dengan arti Bahasa Indonesia: logika informatika, struktur data, algoritma, sistem operasi, basis data, jaringan, OOP, arsitektur, AI/ML, keamanan, dan rekayasa perangkat lunak.',
    entries: CS_ENTRIES.map(([term, meaning, variants]) => ({ term, meaning, variants, source: 'cs-pack' })),
  });
});

// ── 404 untuk API, sisanya biarkan static handler ───────────────────────────
app.all('/api/*', (req, res) => res.status(404).json({ error: 'Endpoint tidak dikenal: ' + req.path }));

// Error handler (mis. body audio terlalu besar)
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Payload terlalu besar.' });
  }
  console.error('[error]', err);
  res.status(500).json({ error: 'Kesalahan server.' });
});

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`SuaraTeks berjalan di http://0.0.0.0:${PORT}`);
});

// Graceful shutdown
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => server.close(() => process.exit(0)));
}
