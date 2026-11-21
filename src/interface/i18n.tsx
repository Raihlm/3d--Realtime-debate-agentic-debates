import { useSettings, UiLang } from '../store/settingsStore';

const en = {
  // setup / new session
  newSession: 'New debate session',
  setTheMotion: 'Configure the debate',
  setupBlurb: 'Two teams of three, a jury and two expert audience members — plus you in the audience. Every agent has its own personality, knowledge level and temper.',
  sessionTitle: 'Session title (optional)',
  motion: 'Motion / topic',
  clashRounds: 'Clash rounds',
  language: 'Debate language',
  voice: 'Voice (TTS)',
  directorCam: 'Director cam',
  offTopic: 'Off-topic policy',
  offTopic_strict: 'Strict — stop at 2 strikes',
  offTopic_normal: 'Normal — stop at 3 strikes',
  offTopic_lenient: 'Lenient — warnings only',
  participation: 'Your participation',
  allowUser: 'Let me interrupt & comment',
  yourName: 'Your name in the audience',
  models: 'Models',
  whoUses: 'Who uses which model',
  editPersonas: 'Edit personalities & knowledge',
  start: 'Start debate',
  arenaReady: 'Arena ready.',
  loadingArena: 'Loading 3D arena…',
  history: 'History',
  on: 'On', off: 'Off',
  // top bar
  newDebate: 'New debate',
  progress: 'Progress',
  tension: 'Tension',
  momentum: 'Momentum',
  // user bar
  addressTo: 'To',
  currentSpeaker: 'Current speaker',
  interrupt: 'Interrupt',
  comment: 'Comment',
  send: 'Send',
  typeHere: 'Say something to the debate…',
  waitingFor: 'Waiting for a response…',
  interjectionsOff: 'Audience interjections are disabled for this session.',
  // transcript
  transcript: 'Transcript',
  accepted: 'Accepted',
  refused: 'Refused',
  strike: 'Strike',
  // history
  sessions: 'Debate sessions',
  noSessions: 'No sessions yet. Start a debate and it will appear here.',
  status_in_progress: 'Live',
  status_finished: 'Finished',
  status_stopped: 'Stopped by jury',
  status_abandoned: 'Unfinished',
  config: 'Configuration',
  recap: 'Recap',
  keyPoints: 'Key points',
  generateRecap: 'Generate recap',
  regenerateRecap: 'Regenerate',
  generating: 'Generating…',
  noRecap: 'No recap yet.',
  rerun: 'Re-run with this config',
  duplicate: 'Edit config & start',
  delete: 'Delete',
  export: 'Export',
  winner: 'Winner',
  rounds: 'rounds',
  turns: 'turns',
  stopReason: 'Stop reason',
  back: 'Back',
  confirmNew: 'Stop the current debate? It will be saved in History as unfinished.',
  stoppedTitle: 'Debate stopped by the jury',
  forfeit: 'wins by forfeit',
};

const id: typeof en = {
  newSession: 'Sesi debat baru',
  setTheMotion: 'Atur debat',
  setupBlurb: 'Dua tim berisi tiga orang, satu juri, dua penonton ahli — dan kamu di kursi penonton. Setiap agen punya kepribadian, tingkat pengetahuan, dan emosi sendiri.',
  sessionTitle: 'Judul sesi (opsional)',
  motion: 'Mosi / topik',
  clashRounds: 'Ronde adu argumen',
  language: 'Bahasa debat',
  voice: 'Suara (TTS)',
  directorCam: 'Kamera sutradara',
  offTopic: 'Aturan keluar topik',
  offTopic_strict: 'Ketat — berhenti di 2 pelanggaran',
  offTopic_normal: 'Normal — berhenti di 3 pelanggaran',
  offTopic_lenient: 'Longgar — hanya peringatan',
  participation: 'Partisipasi kamu',
  allowUser: 'Izinkan saya menyela & berkomentar',
  yourName: 'Nama kamu di kursi penonton',
  models: 'Model',
  whoUses: 'Siapa pakai model apa',
  editPersonas: 'Ubah kepribadian & pengetahuan',
  start: 'Mulai debat',
  arenaReady: 'Arena siap.',
  loadingArena: 'Memuat arena 3D…',
  history: 'Riwayat',
  on: 'Nyala', off: 'Mati',
  newDebate: 'Debat baru',
  progress: 'Progres',
  tension: 'Ketegangan',
  momentum: 'Momentum',
  addressTo: 'Untuk',
  currentSpeaker: 'Pembicara saat ini',
  interrupt: 'Interupsi',
  comment: 'Komentar',
  send: 'Kirim',
  typeHere: 'Sampaikan sesuatu ke forum debat…',
  waitingFor: 'Menunggu tanggapan…',
  interjectionsOff: 'Interupsi penonton dimatikan untuk sesi ini.',
  transcript: 'Transkrip',
  accepted: 'Diterima',
  refused: 'Ditolak',
  strike: 'Pelanggaran',
  sessions: 'Sesi debat',
  noSessions: 'Belum ada sesi. Mulai debat dan sesinya akan muncul di sini.',
  status_in_progress: 'Berlangsung',
  status_finished: 'Selesai',
  status_stopped: 'Dihentikan juri',
  status_abandoned: 'Belum selesai',
  config: 'Konfigurasi',
  recap: 'Rangkuman',
  keyPoints: 'Poin penting',
  generateRecap: 'Buat rangkuman',
  regenerateRecap: 'Buat ulang',
  generating: 'Membuat…',
  noRecap: 'Belum ada rangkuman.',
  rerun: 'Jalankan ulang dengan konfigurasi ini',
  duplicate: 'Ubah konfigurasi & mulai',
  delete: 'Hapus',
  export: 'Ekspor',
  winner: 'Pemenang',
  rounds: 'ronde',
  turns: 'giliran',
  stopReason: 'Alasan dihentikan',
  back: 'Kembali',
  confirmNew: 'Hentikan debat yang sedang berjalan? Debat akan disimpan di Riwayat sebagai belum selesai.',
  stoppedTitle: 'Debat dihentikan oleh juri',
  forfeit: 'menang karena lawan didiskualifikasi',
};

export type I18nKey = keyof typeof en;
const DICT: Record<UiLang, typeof en> = { en, id };

export function useT() {
  const lang = useSettings(s => s.uiLang);
  return (k: I18nKey) => DICT[lang][k] ?? DICT.en[k];
}

export function LangToggle() {
  const lang = useSettings(s => s.uiLang);
  const set = useSettings(s => s.set);
  return (
    <div className="flex rounded-lg overflow-hidden border border-white/10 text-[11px] font-bold">
      {(['en', 'id'] as UiLang[]).map(l => (
        <button key={l} onClick={() => set({ uiLang: l })}
          className={`px-2 py-1 ${lang === l ? 'bg-violet-500 text-white' : 'bg-white/5 text-zinc-400 hover:bg-white/10'}`}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
