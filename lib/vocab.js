'use strict';
/**
 * Util kamus personal pengguna — diverifikasi di server, disimpan di browser.
 * Bentuk entri: { term: string, meaning?: string, variants?: string[] }
 */

const MAX_ENTRIES = 200;
const MAX_TERM = 80;
const MAX_MEANING = 200;
const MAX_VARIANTS = 8;

/** Sanitasi array vocab dari client. */
function sanitizeVocab(input) {
  if (!Array.isArray(input)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue;
    const term = String(raw.term || '').trim().slice(0, MAX_TERM);
    if (!term) continue;
    const key = term.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const variants = Array.isArray(raw.variants)
      ? [...new Set(raw.variants.map(v => String(v).trim().slice(0, MAX_TERM)).filter(Boolean))].slice(0, MAX_VARIANTS)
      : [];
    out.push({ term, meaning: String(raw.meaning || '').trim().slice(0, MAX_MEANING), variants });
    if (out.length >= MAX_ENTRIES) break;
  }
  return out;
}

/** Bangun prompt Whisper yang diperkaya dengan kamus (biasing — bukan fine-tuning). */
function buildWhisperPrompt(basePrompt, vocabEntries) {
  const terms = [];
  if (Array.isArray(vocabEntries)) {
    for (const e of vocabEntries) {
      if (e && e.term) terms.push(e.term);
      if (terms.length >= 150) break;
    }
  }
  let prompt = basePrompt;
  if (terms.length) prompt += ' Kosakata penting: ' + terms.join(', ') + '.';
  return prompt.slice(0, 1100); // jaga di bawah batas ~224 token
}

/** Bangun bagian system prompt LLM dari kamus pengguna. */
function buildLlmVocabSection(vocabEntries) {
  if (!Array.isArray(vocabEntries) || vocabEntries.length === 0) return '';
  const lines = vocabEntries.slice(0, 80).map(e =>
    '- ' + e.term + (e.meaning ? ' — artinya: ' + e.meaning : '')
  );
  return '\n\nKOSAKATA KHUSUS MILIK PENGGUNA — kenali persis, boleh pakai istilah ini apa adanya, jangan diganti kata lain, dan jangan ditandai [kurang jelas]:\n' + lines.join('\n');
}

/** Bangun entri regex varian→term dari kamus pengguna. */
function userVariantEntries(vocabEntries) {
  if (!Array.isArray(vocabEntries)) return [];
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const out = [];
  for (const e of vocabEntries) {
    for (const v of e.variants || []) {
      if (v && v.trim()) out.push(['\\b' + esc(v.trim()) + '\\b', e.term]);
    }
  }
  return out;
}

module.exports = { sanitizeVocab, buildWhisperPrompt, buildLlmVocabSection, userVariantEntries };
