<div align="center">
  <img src="public/assets/logo-192.png" width="96" alt="Logo SuaraTeks">
  <h1>SuaraTeks ✦ Dikte Pintar Indonesia ⇄ Inggris</h1>
  <p><strong>Bicara — langsung jadi tulisan rapi, baku, dan siap kirim.</strong><br>
  Speech-to-text bilingual dengan <em>otak</em> yang memahami konteks: menormalkan slang, membenahi ejaan &amp; tata bahasa, dan merapikan draft <em>sebelum</em> ditulis jadi teks final.</p>
</div>

---

## ✨ Kenapa SuaraTeks?

| | |
|---|---|
| 🎙️ **STT dua jalur** | Browser (Web Speech API, gratis & instan) **atau** Whisper online (OpenAI `gpt-4o-transcribe`, Groq `whisper-large-v3-turbo`, atau endpoint OpenAI-compatible milik sendiri) |
| 🧠 **Otak berlapis** | **Otak Lokal** — korektor kontekstual offline (slang ID/EN, filler words, tanda baca, istilah teknis, segmentasi kalimat ASR tanpa tanda baca). **Otak LLM** — GPT/Llama/dll via endpoint OpenAI-compatible untuk pemahaman konteks penuh |
| 🇮🇩🇬🇧 **Bilingual presisi tinggi** | Dioptimalkan untuk Indonesia & Inggris, termasuk **code-switching** (campur ID–EN yang umum dipakai programmer/profesional Indonesia) dan **slang gaul** |
| 🪄 **5 mode tulisan** | Rapi · Formal · Profesional · Ringkas · Poin-poin |
| 🔍 **Diff highlight** | Kata yang diubah otak di-highlight — kamu melihat <em>apa yang diperbaiki</em>, bukan sekadar hasilnya |
| 🎓 **257 istilah CS Degree** | Matematika diskrit & logika informatika (minterm, maxterm, Karnaugh map, De Morgan, DNF/CNF…) sampai jaringan, DB, OS & ML — sudah ditanam di otak |
| 📖 **Kamus pribadi + review** | Tandai istilah asing (⚑ / Ctrl+Shift+K) → review → ajarkan artinya → selamanya dipakai otak saat STT & editing. Ala Wispr Flow, tapi transparan |
| 📝 **Perintah suara** | Ucapkan "titik", "koma", "baris baru", "paragraf baru", "tanda tanya"… langsung jadi tanda baca |
| 🕓 **Riwayat & ekspor** | 30 hasil terakhir tersimpan lokal; salin 1-klik; unduh `.txt` |
| 🔒 **Privat secara default** | Audio & teks diproses lokal. API key tersimpan hanya di localStorage browser dan diteruskan ke penyedia pilihanmu — server tidak mencatat apa pun |

---

## 🚀 Mulai Cepat

```bash
npm install
npm start
# buka http://localhost:8787
```

Tidak perlu API key untuk mencoba: klik 🎙️, bicara, dan lihat hasilnya. API key hanya dibutuhkan bila kamu ingin akurasi Whisper maksimal atau otak LLM.

### Opsi env (opsional, untuk key di sisi server)

```bash
cp .env.example .env   # lalu isi
```

| Variabel | Fungsi |
|---|---|
| `PORT` | Port server (default `8787`) |
| `GROQ_API_KEY` | Key Groq — STT `whisper-large-v3-turbo` & LLM `llama-3.3-70b-versatile` (ada tier gratis) · https://console.groq.com/keys |
| `OPENAI_API_KEY` | Key OpenAI — STT `gpt-4o-transcribe` & LLM `gpt-4o-mini` · https://platform.openai.com/api-keys |
| `LLM_BASE_URL` | Endpoint OpenAI-compatible lain (OpenRouter, Ollama, vLLM, …) |
| `LLM_API_KEY` / `LLM_MODEL` | Key & model untuk otak LLM |

> Key juga bisa diisi **per-browser** lewat **Pengaturan ⚙️** di UI — tidak wajib menyentuh env. Bila LLM gagal, SuaraTeks otomatis fallback ke otak lokal.

---

## 🎓 Kosakata Teknis CS Degree & Kamus Pribadi

**Situasi:** STT generik sering salah dengar istilah teknis — "minterm" jadi "min term", "maxterm" jadi "max term", "Dijkstra" jadi "dijkastra", "DNF" jadi "dnf" (kecil). Solusi SuaraTeks:

1. **Paket CS Degree bawaan** (`lib/cs-vocab.js`, ±257 istilah) — matematika diskrit & logika informatika, struktur data, algoritma, OS, basis data, jaringan, OOP, arsitektur, AI/ML, keamanan, rekayasa perangkat lunak. Termasuk **varian salah dengar** → istilah baku ("k map" → "Karnaugh map", "de morgan" → "De Morgan") dan kapitalisasi akronim (dnf → DNF, bcnf → BCNF). Selalu aktif, nol konfigurasi.
2. **Whisper biasing** — istilah kamus kamu dikirim sebagai `prompt` ke Whisper saat transkripsi. Inilah teknik yang dipakai Wispr Flow: ASR jauh lebih mungkin menangkap istilah persis, tanpa fine-tuning.
3. **Kamus pribadi + review** (menu 📖 di aplikasi) — temukan istilah asing saat kerja/kuliah → klik **⚑ Tandai** (atau `Ctrl+Shift+K`) → isi artinya saat luang → tersimpan permanen di perangkat. Varian salah dengar yang kamu catat ikut dipetakan ke istilah baku. Bisa **ekspor/impor JSON** untuk dicadangkan atau dibagikan.
4. **Segmen `[kurang jelas]`** hasil AI otomatis dilambangkan sebagai antrean review juga.

### Apakah otak perlu "training" sungguhan?

**Untuk kasus harian (termasuk CS degree & slang): tidak.** Yang efektif adalah *konteks*, bukan bobot model:

| Teknik | Yang dipakai SuaraTeks | Setara fine-tuning? |
|---|---|---|
| Whisper `prompt` biasing | ✅ Ya — kamus kamu + istilah CS | Tidak, tapi sering hasilnya mirip untuk kosakata |
| Perbaikan pasca-ASR (lexicon) | ✅ Ya — ~560 varian istilah + slang | Bukan training, tapi inilah yang menutup 80–90% kasus |
| LLM dengan kamus disuntikkan | ✅ Ya — arti istilah ikut ke instruksi editor | Setara few-shot; bersifat per-request |
| Kamus pribadi yang tumbuh | ✅ Ya — makin dipakai makin paham | Ini "pembelajaran" versi Wispr Flow juga |

**Kalau kamu memang ingin fine-tune Whisper** (mis. untuk rapat dengan istilah internal yang sangat spesifik, atau akurasi maksimum di luar negeri):

1. Ambil **Common Voice** subset Indonesia: `mozilla.org/commonvoice` → unduh dataset `id` (CC0, gratis) — saat ini ratusan jam ujaran Indonesia. Lengkapi dengan data sintetis (TTS) untuk istilah spesifikmu.
2. Pakai **LoRA / PEFT** di atas `whisper-large-v3` (Hugging Face `openai/whisper-large-v3`), GPU ≥ 24 GB (atau Colab Pro), ~50–300 jam audio hasilnya sudah terasa.
3. Tools: `huggingface/transformers` + `peft` + `datasets`; evaluasi dengan WER (word error rate) di hold-out set.
4. Alternatif tanpa GPU: pakai endpoint Whisper komersial + prompt panjang (yang sudah dilakukan app ini) — biayanya jauh lebih murah daripada training.

**Sumber data lain untuk memperluas kamus:** [Common Voice](https://commonvoice.mozilla.org/) (CC0), [OpenSLR Indonesia](https://openslr.org/) (bebas lisensi penelitian), glosarium KBBI & istilah informatika (Kominfo) untuk ejaan baku Indonesia, dan paper/seri buku "Introduction to…" untuk istilah CS.

## 🧠 Cara Kerja Otak Dua Lapis

```
        ┌─────────────────────┐     ┌──────────────┐     ┌─────────────────────────┐
Suara → │ STT engine          │ →  │ Transkrip    │ →  │ Otak penyunting +       │ → Teks final
        └─────────────────────┘     │ mentah (raw) │     │ kamus personal & paket  │
        Web Speech /                └──────────────┘     │ CS Degree (257 istilah) │
        Whisper + biasing prompt                         └─────────────────────────┘
        dari kamus                                       1. Otak Lokal (offline)
                                                         2. Otak LLM (opsional)
```

**Otak Lokal** (`lib/brain.js` + `lib/lexicon.js`) — pipeline kontekstual:

1. Normalisasi unicode & spasi
2. Deteksi bahasa (`id` / `en` / `mixed`)
3. Segmentasi kalimat — termasuk **heuristik jeda bicara** untuk transkrip ASR yang datang tanpa tanda baca sama sekali (memecah di kata penghubung: *lalu, kemudian, dan setelah itu, but, then, however*…)
4. Penghapusan kata pengisi (*eee, um, you know, gitu ya, wkwk*)
5. **Normalisasi slang** berlapis — kolokial umum → baku (mode rapi), lalu ragam formal penuh (*gue → saya, lo → Anda, gak → tidak*)
6. Perbaikan istilah teknis & merek (*git hub → GitHub, open ai → OpenAI, java script → JavaScript*)
7. Dedupe kata kembar, perapian tanda baca & spasi, kapitalisasi cerdas (awal kalimat, *i → I*, hari/bulan, nama kota/negara)
8. Pelaporan transparan: setiap langkah dicatat ("Menormalkan 9 slang…", "Memecah jadi 4 kalimat…") beserta **estimasi keyakinan**

**Otak LLM** (`lib/llm.js`) — editor generatif dengan system prompt bilingual. Memahami niat & konteks lintas kalimat, menyunting register (kasual→formal→bisnis), dan mempertahankan code-switching yang natural. Mode **Ringkas** benar-benar memadatkan, mode **Poin-poin** menyusun daftar butir — di luar jangkauan regex murni.

Contoh hasil otak lokal (mentah → rapi):

> **Mentah:** `eee gue udah ngirim report nya ke email client kmrn tapi blm dibales kayaknya krn dia sibuk bgt`
>
> **Rapi:** `Jadi saya sudah mengirim report nya ke email client kemarin tapi belum dibalas sepertinya karena dia sibuk sekali.`
> *(otak: membuang "eee" · menormalkan 9 slang · menebak batas kalimat · confidence 73%)*

---

## 🛠️ API

| Endpoint | Metode | Keterangan |
|---|---|---|
| `/api/health` | GET | Status server + key yang terkonfigurasi |
| `/api/improve` | POST `{text, mode, brain?}` | Rapikan teks. `brain.provider`: `local` \| `llm` (`apiKey`, `baseUrl`, `model`, `name`). Fallback otomatis ke lokal bila LLM gagal |
| `/api/transcribe` | POST audio (raw body) | STT Whisper. Header: `x-stt-provider: openai\|groq\|custom`, `x-api-key`, `x-base-url`, `x-stt-model`, `x-language: id\|en` (kosong = auto), `x-vocab: minterm,maxterm,…` (biasing) |
| `/api/vocab/pack` | GET | Paket CS Degree (±257 istilah, JSON) untuk diimpor ke kamus pribadi |
| `/api/test-brain` | POST `{brain}` | Uji koneksi otak LLM |

Mode valid: `rapi` · `formal` · `profesional` · `ringkas` · `poin`

Body `/api/improve` menerima `vocab: [{term, meaning?, variants?[]}]` (maks 200 entri) — istilah ini di-apply ke otak lokal (varian→term) dan disuntikkan ke instruksi otak LLM.

---

## 📁 Struktur Proyek

```
├── server.js            # Express: static + /api/* (tanpa framework berat)
├── lib/
│   ├── brain.js         # Otak Lokal — pipeline korektor kontekstual
│   ├── lexicon.js       # Kamus slang ID/EN + istilah teknis + cues segmentasi
│   ├── cs-vocab.js      # Paket 257 istilah CS Degree + varian ASR
│   ├── vocab.js         # Sanitasi & util kamus personal pengguna
│   ├── stt.js           # Proxy Whisper (OpenAI / Groq / OpenAI-compatible) + prompt biasing
│   └── llm.js           # Otak LLM + system prompt editor bilingual + suntik kamus
├── public/              # Frontend SPA (tanpa build step)
│   ├── index.html
│   ├── css/style.css
│   └── js/app.js        # Web Speech, MediaRecorder, visualizer, diff-highlight, riwayat
├── test/brain.test.js   # node:test — 10 kasus ID/EN/mixed
└── Dockerfile
```

---

## 🐳 Docker

```bash
docker build -t suarateks .
docker run -p 8787:8787 -e GROQ_API_KEY=gsk_... suarateks
```

## 🧪 Test

```bash
npm test
```

## ⌨️ Pintasan Keyboard

| Pintasan | Aksi |
|---|---|
| `Spasi` | Mulai / berhenti bicara |
| `Ctrl/⌘ + Enter` | Rapikan dengan otak |
| `Esc` | Tutup pengaturan |

## 🗺️ Roadmap

- [ ] Streaming STT (kata muncul selagi bicara, latensi < 300 ms via Groq WebSocket)
- [x] Kamus istilah pribadi + review kosakata (⚑ / Ctrl+Shift+K) + ekspor/impor JSON
- [x] Paket kosakata CS Degree (257 istilah matematika diskrit & informatika)
- [ ] Kamus istilah kolaboratif tim (share antar anggota tim, self-hosted)
- [ ] Deteksi bahasa otomatis per-kalimat yang lebih akurat
- [ ] Export ke Markdown / Notion / Google Docs
- [ ] Mode konferensi (diarization 2+ pembicara)

## 📄 Lisensi

MIT — bebas dipakai, dimodifikasi, dan disebarkan.
