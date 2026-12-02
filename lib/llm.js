'use strict';
/**
 * LLM editor — "otak" penyunting generatif. Kompatibel dengan semua endpoint
 * chat completions bergaya OpenAI (OpenAI, Groq, OpenRouter, Ollama, vLLM…).
 * Dipakai ketika pengguna mengisi API key; jika tidak, brain.js (lokal) yang jalan.
 */

/** Panduan tetap untuk istilah CS — selalu disertakan. */
const CS_GUIDANCE = 'Istilah Ilmu Komputer & logika informatika dipertahankan sebagai istilah teknis, JANGAN diterjemahkan atau diganti sinonim: minterm, maxterm, Karnaugh map (K-map), De Morgan, tautologi/tautology, DNF, CNF, SOP/POS, Big-O/Big-Theta/Big-Omega, BFS, DFS, Dijkstra, AVL tree, hash table, semaphore, mutex, deadlock, ACID, BCNF, overfitting, backpropagation, fine-tuning, transformer, embedding. Ejaan & kapitalisasi persis seperti di atas.';
const MODE_INSTRUCTIONS = {
  rapi: 'MODE RAPI: tulisan natural sehari-hari yang bersih. Pertahankan karakter & slang yang wajar (mis. "gak" boleh tetap, tapi perjelas bila rancu). Perbaiki ejaan, tanda baca, kapitalisasi, diksi, dan filler. Jangan membuat terlalu formal.',
  formal: 'MODE FORMAL: gunakan ragam baku Bahasa Indonesia (saya/Anda/tidak/sudah/ingin/akan) atau English formal. Hapus semua partikel slang (dong, sih, nih, kok, banget → sangat). Kalimat terstruktur rapi. Cocok untuk dokumen resmi.',
  profesional: 'MODE PROFESIONAL: gaya komunikasi bisnis yang sopan & ringkas. Sapa dengan Tepat, diksi korporat yang wajar, tanpa slang. Cocok untuk email/chat ke klien atau stakeholder.',
  ringkas: 'MODE RINGKAS: versi sependek mungkin tanpa kehilangan informasi penting. Hilangkan pengulangan, basa-basi, dan kata mubazir. Pertahankan keputusan/angka/nama persis.',
  poin: 'MODE POIN-POIN: ubah menjadi daftar bernomor atau bullet markdown ("- "). Satu poin = satu ide. Urutkan dari yang paling penting. Boleh dikelompokkan dengan sub-bullet bila kompleks.',
};

const SYSTEM_PROMPT = `Kamu adalah editor senior bilingual Indonesia–Inggris dengan 15 tahun pengalaman menyunting transkrip dan dokumen.

Tugasmu: mengubah transkrip suara MENTAH (hasil ASR: sering tanpa tanda baca, penuh filler, slang, code-switching ID–EN) menjadi TULISAN FINAL.

CARA KERJA (lakukan di dalam kepala, jangan ditulis):
1. PAHAMI KONTEKS dulu: siapa kemungkinan pembicaranya, topiknya apa, tujuannya apa (laporan? chat? email? keputusan rapat?).
2. Tentukan bahasa: sumber Indonesia → jawab Indonesia. Sumber Inggris → Inggris. Campuran → pertahankan campuran natural seperti penutur Indonesia asli (istilah teknis & bisnis wajar tetap Inggris). JANGAN menerjemahkan.
3. SUNTING: perbaiki tanda baca, kapitalisasi, ejaan, tata bahasa, diksi, kata kembar, dan filler words. Rapikan angka & format (tanggal, jam, persen, nama produk dengan kapitalisasi benar).
4. KOREKSI CERDAS: bila ASR hampir pasti salah dengar (mis. "git hub" → "GitHub", "open ai" → "OpenAI"), perbaiki dengan yakin. Bila ragu, gunakan kata yang paling masuk akal konteks dan tandai tidak.
5. JANGAN mengarang: jangan menambah fakta, angka, atau nama yang tidak ada di transkrip. Bila ada bagian benar-benar tidak terbaca, tulis [kurang jelas].
6. Pertahankan niat & nada pembicara (hormat, santai, tegas) sesuai mode.

OUTPUT: HANYA JSON valid tanpa markdown fence, tanpa teks lain:
{"corrected": string, "language": "id" | "en" | "mixed", "notes": [string singkat Bahasa Indonesia, maksimal 5 butir], "confidence": 0-100}`;

/**
 * @param {{text: string, mode?: string, config?: {apiKey?: string|null, baseUrl?: string|null, model?: string|null, name?: string|null}, vocab?: Array<{term:string, meaning?:string}>}} args
 */
async function improveWithLLM({ text, mode = 'rapi', config = {}, vocab = [] }) {
  const t0 = Date.now();
  const baseUrl = (config.baseUrl || process.env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const isGroq = /groq/i.test(baseUrl);
  const apiKey = config.apiKey || process.env.LLM_API_KEY || (isGroq ? process.env.GROQ_API_KEY : null) || process.env.OPENAI_API_KEY || null;
  if (!apiKey) {
    const err = new Error('API key LLM belum diisi. Isi di Pengaturan → Otak AI (atau set env LLM_API_KEY / GROQ_API_KEY / OPENAI_API_KEY).');
    err.status = 400; err.code = 'NO_LLM_KEY';
    throw err;
  }
  const model = config.model || process.env.LLM_MODEL || (isGroq ? 'llama-3.3-70b-versatile' : 'gpt-4o-mini');
  const modeInstruction = MODE_INSTRUCTIONS[mode] || MODE_INSTRUCTIONS.rapi;
  const { buildLlmVocabSection } = require('./vocab');
  const vocabSection = buildLlmVocabSection(vocab);

  const body = {
    model,
    temperature: 0.2,
    max_tokens: 2000,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: modeInstruction + '\n\n' + CS_GUIDANCE + vocabSection + '\n\nTRANSKRIP MENTAH:\n"""\n' + text + '\n"""' },
    ],
  };

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45_000);
  let res;
  try {
    res = await fetch(baseUrl + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
  } catch (e) {
    const err = new Error(e.name === 'AbortError' ? 'LLM timeout (45 detik).' : 'Gagal menghubungi LLM: ' + e.message);
    err.status = 502; err.code = 'LLM_NETWORK';
    throw err;
  } finally {
    clearTimeout(timer);
  }

  const rawText = await res.text();
  if (!res.ok) {
    // beberapa endpoint tidak mendukung response_format → coba ulang tanpa itu
    if (res.status === 400 && /response_format/i.test(rawText)) {
      delete body.response_format;
      const ctrl2 = new AbortController();
      const timer2 = setTimeout(() => ctrl2.abort(), 45_000);
      let res2;
      try {
        res2 = await fetch(baseUrl + '/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
          body: JSON.stringify(body),
          signal: ctrl2.signal,
        });
      } finally { clearTimeout(timer2); }
      const rawText2 = await res2.text();
      if (!res2.ok) {
        const err = new Error('LLM error (' + res2.status + '): ' + rawText2.slice(0, 300));
        err.status = res2.status === 401 ? 401 : 502; err.code = 'LLM_UPSTREAM';
        throw err;
      }
      return parseLLMResponse(rawText2, { t0, model, config, baseUrl });
    }
    const err = new Error('LLM error (' + res.status + '): ' + rawText.slice(0, 300));
    err.status = res.status === 401 ? 401 : 502; err.code = 'LLM_UPSTREAM';
    throw err;
  }

  return parseLLMResponse(rawText, { t0, model, config, baseUrl });
}

function parseLLMResponse(rawText, meta) {
  let payload;
  try { payload = JSON.parse(rawText); } catch { payload = null; }
  const content = payload?.choices?.[0]?.message?.content ?? rawText;

  // Ambil objek JSON pertama di dalam konten (tahan terhadap fence/teks basa-basi)
  let parsed = null;
  try {
    const m = String(content).match(/\{[\s\S]*\}/);
    parsed = m ? JSON.parse(m[0]) : null;
  } catch { parsed = null; }

  if (parsed && typeof parsed.corrected === 'string' && parsed.corrected.trim()) {
    return {
      corrected: parsed.corrected.trim(),
      notes: Array.isArray(parsed.notes) ? parsed.notes.slice(0, 6) : ['Diedit oleh model bahasa'],
      language: ['id', 'en', 'mixed'].includes(parsed.language) ? parsed.language : 'mixed',
      confidence: clamp(Math.round(Number(parsed.confidence) || 85), 1, 100),
      mode: meta.mode || 'rapi',
      provider: 'llm',
      label: meta.config?.name || nameFromBaseUrl(meta.baseUrl),
      model: meta.model,
      ms: Date.now() - meta.t0,
    };
  }
  // Konten bukan JSON — perlakukan seluruh konten sebagai hasil suntingan
  return {
    corrected: String(content).trim(),
    notes: ['Model tidak mengembalikan JSON — konten dipakai apa adanya'],
    language: 'mixed',
    confidence: 60,
    mode: meta.mode || 'rapi',
    provider: 'llm',
    label: meta.config?.name || nameFromBaseUrl(meta.baseUrl),
    model: meta.model,
    ms: Date.now() - meta.t0,
  };
}

const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const nameFromBaseUrl = (u) => {
  if (/groq/i.test(u)) return 'Groq';
  if (/openrouter/i.test(u)) return 'OpenRouter';
  if (/openai/i.test(u)) return 'OpenAI';
  if (/localhost|127\.0\.0\.1/i.test(u)) return 'Lokal (Ollama/dll)';
  if (/anthropic/i.test(u)) return 'Anthropic-compatible';
  return 'LLM kustom';
};

module.exports = { improveWithLLM, MODE_INSTRUCTIONS };
