'use strict';
/**
 * SuaraTeks Brain — korektor kontekstual lokal (tanpa jaringan/API key).
 *
 * Pipeline:
 *   1. Normalisasi unicode & spasi
 *   2. Deteksi bahasa (id / en / campuran)
 *   3. Segmentasi kalimat (termasuk heuristik untuk ASR tanpa tanda baca)
 *   4. Hapus kata pengisi (disfluencies)
 *   5. Normalisasi slang/kolokial ID + EN (bertahap menurut mode)
 *   6. Perbaikan istilah teknis & merek (ASR: "git hub" → "GitHub")
 *   7. Dedupe kata berulang, perapian tanda baca, kapitalisasi cerdas
 *   8. Gaya per mode: rapi / formal / profesional / ringkas / poin
 *
 * Semua langkah mencatat "notes" (apa yang diperbaiki) untuk ditampilkan di UI,
 * sehingga pengguna melihat penalaran otaknya, bukan sekadar hasil.
 */

const L = require('./lexicon');
const CS = require('./cs-vocab');
const { userVariantEntries } = require('./vocab');

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Pertahankan gaya kapitalisasi: jika match diawali huruf kapital → kapital awal pada dst. */
function matchCase(matched, replacement) {
  if (!replacement) return replacement;
  if (matched.toUpperCase() === matched && matched.length <= 4 && /[A-Z]/.test(matched)) {
    return replacement.toUpperCase();
  }
  if (/^[A-Z]/.test(matched)) {
    return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

/** Terapkan daftar [regexSource, dst] dengan pencocokan case-insensitive + word boundary bawaan leksikon. */
function applyEntries(text, entries, noteAcc) {
  for (const [src, dst] of entries) {
    let re;
    try { re = new RegExp(src, 'gi'); } catch { continue; }
    let count = 0;
    const out = text.replace(re, (m) => {
      count++;
      return matchCase(m, dst);
    });
    if (count > 0) {
      if (dst === '') {
        noteAcc.fillers += count;
      } else {
        noteAcc.slang += count;
        const key = `${src.replace(/\\b|\(|\)/g, '').split('|')[0]} → ${dst}`;
        noteAcc.slangExamples.add(key);
      }
    }
    text = out;
  }
  return text;
}

/** Normalisasi unicode & whitespace dasar. */
function normalizeRaw(t) {
  return t
    .normalize('NFC')
    .replace(/[\u2018\u2019\u201A]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/[\u2013\u2014]/g, '—')
    .replace(/\u00AD/g, '')                    // soft hyphen
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\u00A0|\u202F/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Deteksi bahasa dominan: id / en / mixed. */
function detectLanguage(text) {
  const t = ' ' + text.toLowerCase() + ' ';
  const id = ['yang','dan','di','ke','dari','tidak','dengan','untuk','saya','aku','kamu','ini','itu','adalah','pada','dalam','sudah','belum','juga','akan','bisa','ada','atau','kita','mereka','dia'];
  const en = ['the','and','of','to','in','is','are','you','that','it','for','on','with','this','have','has','not','but','they','we','as','at','from','or','an','be'];
  let idScore = 0, enScore = 0;
  for (const w of id) idScore += (t.match(new RegExp('\\b' + w + '\\b', 'g')) || []).length;
  for (const w of en) enScore += (t.match(new RegExp('\\b' + w + '\\b', 'g')) || []).length;
  if (idScore >= 2 && enScore >= 2 && Math.min(idScore, enScore) / Math.max(idScore, enScore) > 0.35) {
    return { language: 'mixed', idScore, enScore };
  }
  if (idScore >= enScore) return { language: 'id', idScore, enScore };
  return { language: 'en', idScore, enScore };
}

/** Pecah teks jadi kalimat: pakai tanda baca eksplisit, lalu pecah lagi bila terlalu panjang. */
function segmentSentences(text) {
  const explicit = text.split(/(?<=[.!?…])\s+|\n+/).map(s => s.trim()).filter(Boolean);
  const results = [];
  const cues = [...L.SPLIT_CUES_ID, ...L.SPLIT_CUES_EN].map(esc).sort((a, b) => b.length - a.length);
  const cueRe = new RegExp('(?<=\\s)(' + cues.join('|') + ')(?=\\s)', 'i');

  for (const seg of explicit) {
    let words = seg.split(/\s+/);
    if (words.length <= 22) { results.push(seg); continue; }
    // Greedy: pecah di cue terdekat ke tengah sampai potongan ≤ 22 kata
    let guard = 0;
    const walk = (s) => {
      const w = s.split(/\s+/);
      if (w.length <= 22 || guard++ > 12) { results.push(s); return; }
      const mid = w.length / 2;
      // cari posisi cues di antara kata
      const tokens = s.split(/\s+/);
      let best = -1, bestDist = Infinity;
      for (let i = 2; i < tokens.length - 2; i++) {
        const probe = tokens.slice(i, i + 3).join(' ');
        if (cueRe.test(' ' + probe + ' ')) {
          const d = Math.abs(i - mid);
          if (d < bestDist) { bestDist = d; best = i; }
        }
      }
      if (best === -1) { results.push(s); return; }
      walk(tokens.slice(0, best).join(' '));
      walk(tokens.slice(best).join(' '));
    };
    walk(seg);
  }
  return results;
}

/** Perbaikan tanda baca & spasi dalam satu kalimat. */
function fixPunctuation(s, noteAcc) {
  let out = s;
  // spasi sebelum tanda baca → hapus
  out = out.replace(/\s+([,.;:!?])/g, '$1');
  // pastikan spasi setelah koma/titik-koma/titik-dua bila nempel kata
  out = out.replace(/([,;:])(?=[^\s\d)])/g, '$1 ');
  // tanda kurung
  out = out.replace(/\(\s+/g, '(').replace(/\s+\)/g, ')');
  // kutip
  out = out.replace(/"\s+/g, '"').replace(/\s+"/g, '"');
  // titik dua nempel di angka (14:30) tetap aman karena spasi tidak ditambahkan ke digit
  // kolaps multi-titik ke tepat "..."
  out = out.replace(/\.{4,}/g, '…').replace(/\.\./g, '…');
  // hilangkan tanda baca ganda campuran ("!." → "!")
  out = out.replace(/([!?])\./g, '$1');
  // kata berulang persis: "yang yang" → "yang"
  const dup = out.replace(/\b([\p{L}]+)(\s+\1\b)+/giu, '$1');
  if (dup !== out) noteAcc.repeatedWords += (out.match(/\b([\p{L}]+)(\s+\1\b)+/giu) || []).length;
  out = dup;
  // spasi ganda
  out = out.replace(/\s{2,}/g, ' ').trim();
  return out;
}

/** Kapitalisasi cerdas: kalimat pertama, "i" Inggris, hari/bulan. */
function smartCapitalize(s, noteAcc, lang) {
  let out = s.trim();
  // 'i' tunggal → 'I' (hanya relevan untuk Inggris / campuran)
  if (lang !== 'id') {
    out = out.replace(/(^|[^\p{L}])i(?=[^\p{L}]|$)/gu, '$1I');
  }
  // huruf pertama kalimat
  out = out.replace(/^\p{L}/u, (c) => c.toUpperCase());
  // setelah . ! ?
  out = out.replace(/([.!?…]\s+)(\p{L})/g, (m, p1, p2) => p1 + p2.toUpperCase());
  // hari & bulan
  for (const d of L.DAYS_MONTHS) {
    out = out.replace(new RegExp('(^|[^\\p{L}])(' + esc(d) + ')(?![\\p{L}])', 'giu'),
      (m, pre, day) => pre + day.charAt(0).toUpperCase() + day.slice(1));
  }
  // nama tempat/negara
  for (const p of L.PROPER_NOUNS) {
    out = out.replace(new RegExp('(^|[^\\p{L}])(' + esc(p) + ')(?![\\p{L}])', 'giu'),
      (m, pre, name) => pre + name.charAt(0).toUpperCase() + name.slice(1));
  }
  return out;
}

/** Estimasi confidence berbasis rasio perubahan token. */
function tokenChangeRatio(a, b) {
  const A = a.toLowerCase().split(/\s+/).filter(Boolean);
  const B = b.toLowerCase().split(/\s+/).filter(Boolean);
  if (A.length === 0) return 0;
  // LCS sederhana untuk blok kecil; untuk besar pakai sampling
  if (A.length > 400 || B.length > 400) {
    const setB = new Map();
    for (const t of B) setB.set(t, (setB.get(t) || 0) + 1);
    let kept = 0;
    for (const t of A) {
      const n = setB.get(t) || 0;
      if (n > 0) { kept++; setB.set(t, n - 1); }
    }
    return 1 - kept / A.length;
  }
  const dp = Array.from({ length: A.length + 1 }, () => new Array(B.length + 1).fill(0));
  for (let i = 1; i <= A.length; i++) {
    for (let j = 1; j <= B.length; j++) {
      dp[i][j] = A[i - 1] === B[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  return 1 - dp[A.length][B.length] / A.length;
}

/**
 * Perbaiki teks.
 * @param {string} raw
 * @param {{mode?: 'rapi'|'formal'|'profesional'|'ringkas'|'poin'}} opts
 */
function improveLocal(raw, opts = {}) {
  const t0 = Date.now();
  const mode = opts.mode || 'rapi';
  const vocab = Array.isArray(opts.vocab) ? opts.vocab : [];
  const noteAcc = {
    fillers: 0, slang: 0, techTerms: 0, repeatedWords: 0, csTerms: 0,
    slangExamples: new Set(), resegmented: 0, hedgesRemoved: 0, vocabApplied: 0,
  };

  let text = normalizeRaw(String(raw || ''));
  if (!text) {
    return { corrected: '', notes: ['Teks kosong — tidak ada yang perlu diperbaiki.'], language: 'mixed', confidence: 0, mode, ms: 0, provider: 'lokal' };
  }

  const { language } = detectLanguage(text);

  // 1) Hilangkan kata pengisi dulu (agar segmentasi tidak tertipu token "eee")
  for (const f of [...L.ID_FILLERS, ...L.EN_FILLERS]) {
    text = text.replace(new RegExp(f, 'gi'), () => { noteAcc.fillers++; return ' '; });
  }
  // partikel ketawa/kekacauan
  text = text.replace(/\b(wkwk(w|k)*|haha+|hehe+|hihi+|wk+)\b/gi, () => { noteAcc.fillers++; return ' '; });
  text = text.replace(/\s{2,}/g, ' ').trim();

  // 2) Segmentasi kalimat (+heuristik ASR tanpa tanda baca)
  if (mode === 'poin') {
    // pecah alur berurutan menjadi aksi-aksi terpisah
    text = text.replace(/\s+(lalu|terus|kemudian|setelah itu|dan kemudian|lalu kemudian|lalu setelah itu|and then|and after that|then)\s+/gi, '. ');
    text = text.replace(/,\s*/g, '. '); // daftar verbal: koma = pemisah aksi
  }
  const beforeSeg = text.split(/\s+/).length;
  let sentences = segmentSentences(text);
  if (sentences.length > 1) {
    // hitung berapa kalimat baru yang tercipta oleh heuristik
    const explicitCount = normalizeRaw(String(raw)).split(/[.!?…]+(\s|$)|\n+/).filter(s => s.trim()).length;
    noteAcc.resegmented = Math.max(0, sentences.length - explicitCount);
  }

  // 3) Normalisasi leksikon per kalimat (per mode)
  const formalLike = mode === 'formal' || mode === 'profesional';
  sentences = sentences.map((s) => {
    s = fixPunctuation(s, noteAcc);
    s = applyEntries(s, L.ID_RAPI, noteAcc);
    s = applyEntries(s, L.EN_RAPI, noteAcc);
    if (formalLike) {
      s = applyEntries(s, L.ID_FORMAL_EXTRA, noteAcc);
      s = applyEntries(s, L.EN_FORMAL_EXTRA, noteAcc);
      // sapaan & kata ganti formal
      s = s.replace(/\baku\b/gi, 'saya');
      s = s.replace(/\bkamu\b/gi, 'Anda');
    }
    if (mode === 'ringkas') {
      s = s.replace(/\bsangat\b/gi, 'sangat'); // noop eksplisit
      const m = s.match(new RegExp(L.HEDGE_OPENERS[0], 'i'));
      if (m) { noteAcc.hedgesRemoved++; s = s.slice(m[0].length); }
      s = s.replace(/\b(sangat|amat)\b(\s+\p{L}+)?/giu, (m0) => m0); // placeholder simetris
    }
    // istilah teknis (setelah slang agar "git hub" yang dipisah tetap ketemu)
    for (const [a, b] of L.TECH_TERMS) {
      const re = new RegExp('(^|[^\\p{L}\\p{N}])(' + esc(a) + ')(?![\\p{L}\\p{N}])', 'giu');
      const next = s.replace(re, (m, pre) => { noteAcc.techTerms++; return pre + b; });
      s = next;
    }
    // istilah CS/matematika diskrit — varian ASR (min term → minterm, dst.)
    for (const [v, canonical] of CS.CS_VARIANT_MAP) {
      const re = new RegExp('(^|[^\\p{L}\\p{N}])(' + esc(v) + ')(?![\\p{L}\\p{N}])', 'giu');
      const next = s.replace(re, (m, pre) => { noteAcc.csTerms++; return pre + canonical; });
      s = next;
    }
    // kapitalisasi akronim CS (dnf → DNF, bcnf → BCNF, dst.)
    for (const [a, b] of CS.CS_CASING) {
      const re = new RegExp('(^|[^\\p{L}\\p{N}])(' + esc(a) + ')(?![\\p{L}\\p{N}])', 'giu');
      s = s.replace(re, (m, pre) => pre + b);
    }
    // kamus personal pengguna — varian ASR → term milik pengguna
    for (const [src, dst] of userVariantEntries(vocab)) {
      let re;
      try { re = new RegExp(src, 'gi'); } catch { continue; }
      const next = s.replace(re, () => { noteAcc.vocabApplied++; return dst; });
      s = next;
    }
    // profesional: hindari kata-kata terlalu santai yang lolos
    if (mode === 'profesional') {
      s = s.replace(/\bmau\b/gi, 'ingin');
      s = s.replace(/\bbanget\b/gi, 'sekali');
      s = s.replace(/\bnggak|gak|ga\b/gi, 'tidak');
    }
    return s.trim();
  }).filter(Boolean);

  // 4) Rakit ulang — pastikan setiap kalimat ditutup tanda baca
  sentences = sentences.map(s => {
    const capped = smartCapitalize(s, noteAcc, language);
    return /[.!?…"')]$/.test(capped) ? capped : capped + '.';
  });
  let out = sentences.join(' ');

  // 5) Tanda baca akhir wajib + perapian global
  out = fixPunctuation(out, noteAcc).trim();
  if (out && !/[.!?…"')]$/.test(out)) out += '.';
  // pastikan kapital setelah titik yang baru ditambahkan segmen
  out = out.replace(/([.!?…]\s+)(\p{L})/gu, (m, p1, p2) => p1 + p2.toUpperCase());

  // 6) Mode "poin": ubah kalimat jadi bullet list
  if (mode === 'poin') {
    const bullets = segmentSentences(out.replace(/\.\s+/g, '.\n')).length > 1
      ? out.split(/(?<=[.!?])\s+/).map(s => s.trim()).filter(Boolean)
      : [out];
    if (bullets.length > 1) {
      out = bullets.map(b => '• ' + b.replace(/\.$/, '')).join('\n');
      noteAcc.bulletized = bullets.length;
    }
  }

  // 7) Confidence
  const ratio = tokenChangeRatio(text, out);
  const confidence = Math.max(0.6, Math.min(0.99, 0.94 - ratio * 0.45));

  // 8) Notes manusiawi (Bahasa Indonesia)
  const notes = [];
  if (noteAcc.fillers > 0) notes.push(`Menghapus ${noteAcc.fillers} kata pengisi (eee, um, you know, …)`);
  if (noteAcc.resegmented > 0) notes.push(`Memecah teks menjadi ${noteAcc.resegmented + 1} kalimat dengan menebak batas jeda bicara`);
  if (noteAcc.slang > 0) {
    const ex = [...noteAcc.slangExamples].slice(0, 4).join(', ');
    notes.push(`Menormalkan ${noteAcc.slang} slang/kolokial (${ex}${noteAcc.slangExamples.size > 4 ? ', …' : ''})`);
  }
  if (formalLike) notes.push('Menerapkan ragam baku (saya / Anda / tidak / sudah)');
  if (mode === 'profesional') notes.push('Menyesuaikan diksi ke gaya komunikasi profesional');
  if (mode === 'ringkas' && noteAcc.hedgesRemoved > 0) notes.push(`Memangkas ${noteAcc.hedgesRemoved} pembuka basa-basi (oke, jadi, nah, …)`);
  if (noteAcc.techTerms > 0) notes.push(`Memperbaiki ${noteAcc.techTerms} istilah teknis/merek (API, GitHub, …)`);
  if (noteAcc.csTerms > 0) notes.push(`Mengenali ${noteAcc.csTerms} istilah CS/matematika diskrit (minterm, maxterm, Karnaugh, …)`);
  if (noteAcc.vocabApplied > 0) notes.push(`Memakai ${noteAcc.vocabApplied} kosakata dari kamus pribadimu`);
  if (noteAcc.repeatedWords > 0) notes.push(`Menghapus ${noteAcc.repeatedWords} kata kembar berturut-turut`);
  if (noteAcc.bulletized) notes.push(`Mengubah menjadi ${noteAcc.bulletized} poin ringkas`);
  if (notes.length === 0) notes.push('Transkrip sudah rapi — hanya dibersihkan spasinya');

  return {
    corrected: out,
    notes,
    language,
    confidence: Math.round(confidence * 100),
    mode,
    provider: 'lokal',
    ms: Date.now() - t0,
    stats: {
      words: out.split(/\s+/).filter(Boolean).length,
      chars: out.length,
      sentences: segmentSentences(out).length,
    },
  };
}

module.exports = { improveLocal, detectLanguage, segmentSentences };
