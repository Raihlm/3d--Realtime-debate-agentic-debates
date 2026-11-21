# PROJECT AUDIT TRAIL — Debate Arena 3D

Dokumen ini mencatat **apa itu aplikasinya**, **setiap permintaan (request) yang masuk**, **perubahan yang dilakukan untuk tiap request**, serta **jejak audit (audit trail) setiap fitur**: kapan ditambahkan, file apa yang disentuh, dan bagaimana diverifikasi.

---

## 1. Penjelasan singkat aplikasi

**Debate Arena 3D** adalah simulasi debat 3D antar agen AI yang berjalan di browser.

1. Kamu menulis sebuah **mosi/topik** (misalnya *"Media sosial lebih banyak merugikan remaja"*).
2. Di aula debat 3D, 9 agen AI berdebat secara langsung:
   - **Tim Pro (3 orang)** — mendukung mosi.
   - **Tim Kontra (3 orang)** — menolak mosi.
   - **1 Juri / Moderator** — memandu jalannya debat, menegur, memberi skor, dan bisa **menghentikan debat** bila keluar topik.
   - **2 Penonton ahli** — mengoreksi fakta dan mengkritik logika para debater.
3. **Kamu sendiri** duduk di kursi penonton dan boleh **menyela (interupsi)** atau **berkomentar**. Agen yang kamu ajak bicara berhak **menerima atau menolak**.
4. Setiap agen punya **kepribadian, tingkat pengetahuan (novice → scholar), dan temperamen** yang berbeda. Mereka juga punya **emosi** (tenang, percaya diri, gugup, marah, malu, dll.) yang berubah sepanjang debat dan terlihat di wajah, warna tubuh, dan gerakan karakter 3D.
5. Setiap sesi debat **tersimpan di Riwayat** lengkap dengan konfigurasi, progres (selesai/belum), skor, transkrip, dan **rangkuman dalam Bahasa Inggris & Indonesia**.

**Model AI yang dipakai (gratis):**
- **Lokal:** Qwen 3.5 lewat Ollama (`qwen3.5:latest`).
- **Cloud:** Gemini free tier, hanya model **flash-lite** (default `gemini-3.1-flash-lite`).
- Setiap agen bisa diatur memakai model mana. Bila sebuah model gagal (deprecated, kena rate limit, offline), aplikasi **otomatis pindah ke model cadangan**.

### Alur kerja (sederhana)

```
Kamu isi konfigurasi ──► DebateSession (rekam ke Riwayat)
                              │
                              ▼
        DebateEngine (naskah debat + emosi + interupsi + cek topik)
                              │  minta jawaban JSON
                              ▼
        ModelRouter ──► Gemini flash-lite  ─┐ (fallback otomatis)
                    └─► Qwen lokal (Ollama) ◄┘
                              │
                              ▼
        Pemutar giliran ──► StageDirector (gerakan & ekspresi 3D)
                        └─► UI (gelembung bicara, transkrip, skor)
```

### Cara menjalankan

```bash
ollama serve            # pastikan Ollama jalan dan qwen3.5 sudah di-pull
npm install
npm run dev             # buka http://localhost:3000 di Chrome/Edge (butuh WebGPU)
```

---

## 2. Ringkasan fitur & status

| # | Fitur | Versi | Status |
|---|---|---|---|
| F1 | Arena debat 3D (dibangun dari *The Delegation*) | v1 | ✅ |
| F2 | 9 agen: 2 tim × 3, juri, 2 penonton ahli; kepribadian & pengetahuan berbeda | v1 | ✅ |
| F3 | Model emosi + ketegangan (interupsi, teguran juri, koreksi fakta) | v1 | ✅ |
| F4 | 2 LLM gratis (Qwen lokal + Gemini), pilihan model per agen, fallback otomatis | v1 | ✅ |
| F5 | Gemini dibatasi ke model gratis flash-lite (`gemini-3.1-flash-lite`) | v1.1 | ✅ |
| B1 | Bug: avatar & arena 3D tidak muncul | v2 | ✅ Diperbaiki |
| F6 | User sebagai penonton: bisa menyela/komentar; agen berhak menerima/menolak | v2 | ✅ |
| F7 | Juri berhak menghentikan debat bila keluar dari topik | v2 | ✅ |
| F8 | Riwayat sesi + konfigurasi + progres + rangkuman EN/ID | v2 | ✅ |
| F9 | Tambah sesi/kompetisi debat baru + pengaturan konfigurasinya | v2 | ✅ |
| D1 | Dokumentasi audit trail (file ini) | v2 | ✅ |

---

## 3. Audit trail per request

### Request #1 — Membangun aplikasi awal (v1)

**Permintaan:** gunakan repo `arturitu/the-delegation` sebagai dasar desain. Buat simulasi debat (topik dari user): 2 tim × 3 anggota dengan kepribadian dan penguasaan materi berbeda, 1 juri sebagai moderator, dan 2 penonton berpengetahuan lebih yang mengoreksi dan mengkritik. Agen harus punya emosi dan debat harus terasa tegang. Agen dibagi ke 2 LLM gratis (Qwen lokal + Gemini free tier), modelnya bisa dipilih, dan ada fallback bila model deprecated.

**Keputusan dari user:**
- **Pembagian model:** juri, penonton, dan kapten tim memakai Gemini; debater lainnya memakai Qwen.
- **Bahasa:** bisa dipilih, default Inggris.
- **Suara TTS:** tersedia sebagai opsi, default mati.

**Perubahan:**

1. **Fondasi.** Menyalin engine 3D dari *The Delegation*: renderer WebGPU, karakter animasi berbasis GPU, pathfinding navmesh, dan state machine. Lapisan kanban/agensi yang lama dibuang.
2. **Arena debat** (`src/simulation/world/ArenaBuilder.ts`)
   - Meja juri, meja Tim Pro (barat) dan Tim Kontra (timur), podium tengah, dan galeri penonton.
   - Furnitur memakai mesh dari `office.glb`.
   - Navmesh grid dibuat secara prosedural.
   - Ada cincin ketegangan di lantai dan layar skor.
3. **Mesin debat** (`src/debate/DebateEngine.ts`). Urutan fase:
   1. Pembukaan
   2. Opening
   3. Ronde adu argumen (dengan putusan juri)
   4. Giliran penonton
   5. Penutup
   6. Vonis
4. **Model emosi** (`src/debate/EmotionModel.ts`)
   - Setiap agen punya emosi, stres, dan dendam (grudge) terhadap agen lain.
   - Ketegangan ruangan dihitung dari 0 sampai 100.
5. **Router model** (`src/llm/ModelRouter.ts`): mengatur rantai fallback, menandai model yang "mati" (deprecated), menangani cooldown 429, mendeteksi provider offline, dan membatasi kecepatan request (rate limiter).
6. **UI**
   - Layar setup.
   - Top bar berisi meteran ketegangan dan momentum.
   - Panel agen dan transkrip.
   - Gelembung bicara di atas karakter 3D.
   - Modal vonis dan log model.

**Verifikasi:**
- `tsc` dan `vite build` lolos.
- Debat penuh dijalankan headless di Chrome tanpa key Gemini. Hasilnya:
  - 30 giliran, termasuk 3 interupsi, 4 teguran juri, dan 5 koreksi fakta;
  - ketegangan puncak 82;
  - vonis keluar;
  - 5 agen yang diatur ke Gemini otomatis pindah ke Qwen.
- Uji fallback:
  - key Gemini yang salah terdeteksi lalu Gemini dilewati;
  - model lokal palsu ditandai deprecated lalu router kembali ke `qwen3.5:latest`.

### Request #2 — Hanya pakai Gemini gratis (v1.1)

**Permintaan:** *"jangan pake model carbon dll, pake gemini-3.1-flash-lite aja yang gratis"*.

**Perubahan:**
- Default Gemini diubah ke `gemini-3.1-flash-lite`. Daftar cadangannya hanya model **flash-lite**: `gemini-3.1-flash-lite-preview` dan `gemini-2.5-flash-lite`.
- Daftar model dari API Google difilter dengan `isAllowedGeminiModel()`, sehingga fallback **tidak pernah** naik ke model flash biasa atau pro.
- Pengaturan lama di browser dimigrasikan otomatis (persist version 2). RPM default dinaikkan ke 10.
- File: `src/llm/providers/GeminiProvider.ts`, `src/llm/ModelRouter.ts`, `src/store/settingsStore.ts`, `README.md`.

**Verifikasi:** `tsc` lolos. Uji dengan key Gemini asli belum dilakukan karena key tidak tersedia di lingkungan pengujian.

### Request #3 — Bug avatar 3D + fitur v2 + dokumentasi

#### B1 · Bug: avatar 3D tidak muncul

- **Gejala:** layar 3D gelap. Badge emoji dan gelembung bicara tetap muncul di posisi yang benar, tetapi karakter, lantai, dan furnitur tidak terlihat.
- **Akar masalah:** saat file diubah ketika halaman masih terbuka, Vite melakukan hot-reload dan React me-remount komponen App. Akibatnya renderer baru dibuat, tetapi **canvas lama yang sudah mati tidak dihapus dari DOM**. Canvas lama yang kosong tetap di atas, sementara canvas baru terdorong ke bawah layar.
  - Terbukti lewat reproduksi: setelah hot-reload ada 3 canvas, dengan posisi `top=0`, `top=800`, dan `top=1600`.
- **Perbaikan** (`src/simulation/core/Engine.ts`):
  - `dispose()` menghentikan animation loop dan menghapus canvas dari DOM.
  - Konstruktor membersihkan canvas sisa sebelum menambahkan canvas baru.
  - Canvas diberi `position: absolute`, sehingga tidak pernah bisa mendorong canvas lain.
- **Verifikasi:** setelah hot-reload hanya tersisa 1 canvas (`top=0`), dan arena serta karakter tampil normal.

#### F6 · User sebagai penonton yang boleh menyela & berkomentar

- **Bilah input** (`src/interface/UserInputBar.tsx`) di bawah layar, berisi:
  - mode **Interupsi** atau **Komentar**;
  - pilihan tujuan: pembicara saat ini atau agen tertentu;
  - kolom teks.
- **Mekanisme** (`DebateEngine.userInterject`):
  - Ucapan user langsung masuk antrean **paling depan**.
  - Mode interupsi **memotong** pidato yang sedang berjalan (ditandai ✂).
  - Mode komentar menunggu pembicara selesai.
  - Pemutar menahan giliran berikutnya sampai agen yang dituju selesai menjawab.
- **Hak menolak.** Agen yang dituju menjawab dengan `decision: accept | refuse`, sesuai karakternya (temperamen, stres, dan apakah jawabannya menguntungkan timnya). Hasilnya tampil sebagai badge ✓ *Diterima* / ✋ *Ditolak*.
  - Hak yang sama juga berlaku untuk interupsi **dari penonton AI** (balasan setelah koreksi fakta) dan **dari lawan debat** (balasan balik).
- **Bila yang dituju juri,** juri memutuskan apakah interupsi diizinkan atau dinyatakan *out of order*.
- **Dampak:** emosi agen yang disela ikut berubah (stres naik). Jawaban debater yang menerima interupsi juga dicek relevansinya oleh juri (lihat F7).
- **Bisa dimatikan** per sesi (`allowUserInterjections`). Nama user di kursi penonton juga bisa diatur.

#### F7 · Juri berhak menghentikan debat bila keluar topik

- Setelah setiap pidato debater (opening, sanggahan, balasan, jawaban ke user, penutup), juri menilai relevansinya terhadap mosi (`buildTopicCheck`).
  - Hasilnya: `on_topic`, `severity: none | minor | major`, dan `reason`.
  - Cek ini dijalankan di **model lokal** agar kuota Gemini tetap hemat, dengan fallback ke Gemini.
- **Pelanggaran (strike) dihitung per tim:**
  - `minor` bernilai +1;
  - `major` bernilai +2, kecuali pada mode longgar.
- **Aturan yang bisa dipilih per sesi:**

  | Aturan | Kapan debat dihentikan |
  |---|---|
  | Ketat | pada 2 pelanggaran |
  | Normal | pada 3 pelanggaran |
  | Longgar | tidak pernah; hanya peringatan |

- **Sebelum batas:** juri memotong debater ("Off-topic!"), menyebut ulang mosinya, dan menyebut sisa jatah pelanggaran. Stres debater tersebut naik.
- **Saat batas tercapai:** juri **menghentikan debat** (giliran `stop`). Tim pelanggar **kalah karena diskualifikasi (forfeit)**, dengan skor conduct 1.
  - Sesi tercatat berstatus **"Dihentikan juri"** beserta alasannya.
  - Modal vonis menampilkan "⛔ Debat dihentikan oleh juri".
- Agar fitur ini bisa muncul secara alami, debater novice yang temperamental dan sedang stres kadang (±30%) ngelantur. Penonton AI juga bisa mengkritik klaim yang keluar topik.

#### F8 · Riwayat sesi + konfigurasi + progres + rangkuman EN/ID

- **Store baru** `src/store/sessionsStore.ts`, disimpan di localStorage, maksimal 40 sesi. Setiap sesi menyimpan:
  - **konfigurasi lengkap**: judul, mosi, jumlah ronde, bahasa, aturan topik, partisipasi user, model Gemini/lokal, pembagian model per agen, dan snapshot persona;
  - **status**: Berlangsung / Selesai / Dihentikan juri / Belum selesai;
  - **progres**: fase, ronde, dan persentase, dihitung dari langkah naskah;
  - skor ronde, vonis, alasan berhenti, **transkrip**, dan statistik (ketegangan puncak, interupsi, koreksi, teguran, interjeksi user, penolakan, pelanggaran topik).
- Sesi yang masih "berlangsung" ketika halaman di-reload otomatis ditandai **Belum selesai**.
- **Rangkuman bilingual** (`src/debate/recap.ts`):
  - LLM membuat `recap_en`, `recap_id`, dan poin-poin penting dalam **Bahasa Inggris dan Indonesia**.
  - Dibuat otomatis saat debat selesai atau dihentikan juri.
  - Untuk sesi yang belum selesai, tersedia tombol **Buat rangkuman**, dan rangkumannya menjelaskan sampai mana debat berjalan.
- **Panel Riwayat** (`src/interface/HistoryPanel.tsx`):
  - Daftar sesi: status, tanggal, pemenang, dan bar progres.
  - Detail sesi: konfigurasi, statistik, rangkuman dengan toggle English/Indonesia, transkrip, ekspor `.md` (termasuk rangkuman), dan hapus.
- **Bahasa antarmuka:** UI untuk fitur v2 dan label utama tersedia dalam **EN / ID** (toggle di header) lewat `src/interface/i18n.tsx`.

#### F9 · Tambah debat / sesi baru + pengaturan konfigurasinya

- Tombol **"+ Debat baru"** di top bar. Bila ada debat yang sedang berjalan, aplikasi meminta konfirmasi lalu menyimpannya sebagai *Belum selesai*.
- **Layar konfigurasi sesi** (pengembangan dari layar setup) kini memiliki:
  - judul sesi;
  - mosi;
  - jumlah ronde;
  - bahasa debat;
  - suara TTS dan kamera sutradara;
  - **aturan keluar topik**;
  - **partisipasi user** (izin interupsi dan nama);
  - pengaturan model;
  - pembagian model per agen;
  - editor kepribadian.
- Dari Riwayat tersedia dua aksi:
  - **Jalankan ulang dengan konfigurasi ini**: langsung mulai dengan konfigurasi yang sama.
  - **Ubah konfigurasi & mulai**: memuat konfigurasi ke form untuk diedit dulu.
- Konfigurasi dibekukan saat sesi dimulai (`toConfig()`), sehingga mengubah pengaturan di tengah jalan tidak memengaruhi sesi yang sedang berjalan.

#### Perubahan pendukung v2

- `src/debate/types.ts`: jenis giliran baru `user`, `response`, `topic_warning`, `stop`; field `decision`, `userMode`, `offTopic`, `progress`; serta tipe `SessionConfig`, `SessionRecord`, `SessionRecap`, `SessionStats`.
- `src/debate/prompts.ts`: skema `SCHEMA_RESPONSE`, `SCHEMA_TOPIC`, `SCHEMA_STOP`, `SCHEMA_RECAP`; aturan "tetap di mosi" di system prompt; penjelasan sisi Pro/Kontra yang eksplisit.
- `src/llm/ModelRouter.ts`: field wajib pada jawaban bisa diatur (`requiredKey`), untuk cek topik dan rangkuman yang tidak punya field `speech`.
- `src/simulation/StageDirector.ts`: user tidak punya avatar, jadi ada pengaman untuk ID user. Agen yang diajak bicara user menoleh ke arah galeri penonton.
- `src/store/settingsStore.ts`: field konfigurasi baru, `toConfig()` / `loadConfig()`, dan migrasi persist ke versi 3.
- `src/store/debateStore.ts`: `sessionId`, `config`, `cast` (agen + user), `progress`, `stopReason`, `awaitingUser`.

**Verifikasi v2:** lihat bagian 4.

---

## 4. Log verifikasi

| Tanggal | Uji | Hasil |
|---|---|---|
| 2026-11-21 | `tsc --noEmit`, `vite build` | ✅ Lolos |
| 2026-11-21 | Debat penuh 1 ronde (Qwen lokal, tanpa key Gemini) | ✅ 30 giliran, vonis keluar, fallback Gemini → Qwen |
| 2026-11-21 | Fallback: key Gemini salah + model lokal palsu | ✅ Gemini dilewati, model palsu ditandai mati, kembali ke `qwen3.5:latest` |
| 2026-11-22 | Reproduksi bug canvas setelah hot-reload | ✅ Sebelum: 3 canvas (2 di luar layar). Sesudah: 1 canvas, arena tampil |
| 2026-11-22 | `tsc --noEmit` + `vite build` setelah v2 | ✅ Lolos |
| 2026-11-22 | **F6:** interupsi user lewat input bar (*"which football team do you support?"*) ke Marcus | ✅ Pidato Marcus terpotong (✂), Marcus **menolak** ("Football? Irrelevant… Stay on topic") |
| 2026-11-22 | **F6:** komentar user ke Rico (*"tell us about your weekend and favourite movies"*) | ✅ Rico **menolak** ("Focus on the motion, not my movies!") |
| 2026-11-22 | **F6:** hak menolak interupsi dari lawan/penonton AI | ✅ Okafor menolak interupsi Tanaka (*refuse*), Crane menerima koreksi Marsh (*accept*). Total 3 penolakan dalam satu debat |
| 2026-11-22 | **F7:** debat mode *ketat*, 1 ronde | ✅ Juri menghentikan debat pada 69%, Tim Kontra menang karena diskualifikasi, status "Dihentikan juri" beserta alasannya |
| 2026-11-22 | **F7:** juri terlalu galak (argumen emosional yang masih on-topic dinilai *major* dan langsung stop). **Diperbaiki:** pelanggaran pertama selalu peringatan; prompt cek topik dibuat lebih adil | ✅ Uji 4 kalimat: emosional ✔ on, data ✔ on, akhir pekan/film ✔ off-major, sepak bola ✔ off-major |
| 2026-11-22 | **F8:** rangkuman otomatis setelah debat dihentikan juri | ✅ `recap_en` + `recap_id` + 6 poin penting (ID) tersimpan di riwayat |
| 2026-11-22 | **F8:** sesi dihentikan user di tengah jalan | ✅ Status "Belum selesai", progres 17%, fase Opening, 4 giliran. Tombol "Buat rangkuman" menghasilkan rangkuman ID yang menjelaskan debat berhenti prematur |
| 2026-11-22 | **Bug ditemukan saat uji F8:** setelah Stop, record tertimpa jadi "in_progress / 0 giliran" karena pemutar menyimpan ulang setelah state di-reset. **Diperbaiki** dengan guard di `DebateSession.persist()` | ✅ Diuji ulang, record benar |
| 2026-11-22 | **F9:** layar konfigurasi sesi (judul, aturan topik, partisipasi, EN/ID), tombol "+ Debat baru", riwayat (daftar & detail) | ✅ Diperiksa lewat screenshot headless Chrome |

---

## 5. Struktur proyek (ringkas)

```
src/
  debate/        DebateEngine, DebateSession, EmotionModel, prompts, recap, roster, tts, types
  llm/           ModelRouter (fallback), providers Gemini & Ollama, jsonUtils
  simulation/    engine 3D (dari The Delegation), ArenaBuilder, StageDirector, SceneManager
  interface/     SetupModal (konfigurasi sesi), TopBar, RosterPanel, TranscriptPanel,
                 UserInputBar, HistoryPanel, VerdictModal, ModelLogPanel, Overlay3D, i18n
  store/         settingsStore, debateStore, sessionsStore (riwayat), viewStore
```

## 6. Keterbatasan yang diketahui

- Jalur deprecation khusus Gemini (memilih model lain dari daftar resmi Google) belum diuji dengan key asli.
- Sesi yang belum selesai **tidak bisa dilanjutkan** dari titik terakhir. Yang tersedia adalah "jalankan ulang" atau "ubah konfigurasi & mulai".
- Riwayat disimpan di localStorage browser, jadi tidak tersinkron antar perangkat. Maksimal 40 sesi.
- Model 3D berlisensi CC BY-NC 4.0 (Arturo Paracuellos), sehingga tidak boleh untuk penggunaan komersial.
