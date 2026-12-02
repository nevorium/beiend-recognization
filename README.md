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

## 🧠 Cara Kerja Otak Dua Lapis

```
        ┌─────────────┐     ┌──────────────┐     ┌─────────────────────┐
Suara → │  STT engine │ →  │ Transkrip    │ →  │ Otak penyunting     │ → Teks final
        └─────────────┘     │ mentah (raw) │     └─────────────────────┘
        Web Speech /        └──────────────┘       1. Otak Lokal (offline)
        Whisper API                               2. Otak LLM (opsional)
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
| `/api/transcribe` | POST audio (raw body) | STT Whisper. Header: `x-stt-provider: openai\|groq\|custom`, `x-api-key`, `x-base-url`, `x-stt-model`, `x-language: id\|en` (kosong = auto) |
| `/api/test-brain` | POST `{brain}` | Uji koneksi otak LLM |

Mode valid: `rapi` · `formal` · `profesional` · `ringkas` · `poin`

---

## 📁 Struktur Proyek

```
├── server.js            # Express: static + /api/* (tanpa framework berat)
├── lib/
│   ├── brain.js         # Otak Lokal — pipeline korektor kontekstual
│   ├── lexicon.js       # Kamus slang ID/EN + istilah teknis + cues segmentasi
│   ├── stt.js           # Proxy Whisper (OpenAI / Groq / OpenAI-compatible)
│   └── llm.js           # Otak LLM + system prompt editor bilingual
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
- [ ] Kamus istilah pribadi (nama proyek/produk disimpan pengguna)
- [ ] Deteksi bahasa otomatis per-kalimat yang lebih akurat
- [ ] Export ke Markdown / Notion / Google Docs
- [ ] Mode konferensi (diarization 2+ pembicara)

## 📄 Lisensi

MIT — bebas dipakai, dimodifikasi, dan disebarkan.
