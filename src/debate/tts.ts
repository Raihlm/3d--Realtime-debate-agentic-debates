import { Emotion, Persona } from './types';

const LANG_CODES: Record<string, string> = {
  english: 'en', indonesian: 'id', 'bahasa indonesia': 'id', bahasa: 'id', spanish: 'es', french: 'fr',
  german: 'de', japanese: 'ja', chinese: 'zh', portuguese: 'pt', italian: 'it', dutch: 'nl', korean: 'ko', arabic: 'ar', malay: 'ms',
};

const EMO_MOD: Partial<Record<Emotion, { pitch: number; rate: number }>> = {
  angry: { pitch: 0.92, rate: 1.15 },
  frustrated: { pitch: 0.96, rate: 1.08 },
  nervous: { pitch: 1.1, rate: 1.12 },
  embarrassed: { pitch: 1.05, rate: 0.95 },
  sad: { pitch: 0.9, rate: 0.88 },
  happy: { pitch: 1.1, rate: 1.05 },
  smug: { pitch: 0.95, rate: 0.95 },
  surprised: { pitch: 1.15, rate: 1.1 },
};

function langCode(language: string): string {
  const l = language.trim().toLowerCase();
  return LANG_CODES[l] ?? (l.length <= 3 ? l : 'en');
}

let current: SpeechSynthesisUtterance | null = null;

export function ttsAvailable(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

/** Speak and resolve when finished (or after a safety timeout). */
export function speak(text: string, persona: Persona, emotion: Emotion, language: string, speed: number): Promise<void> {
  if (!ttsAvailable()) return Promise.resolve();
  const synth = window.speechSynthesis;
  synth.cancel();
  const code = langCode(language);
  const voices = synth.getVoices().filter(v => v.lang.toLowerCase().startsWith(code));
  const u = new SpeechSynthesisUtterance(text);
  if (voices.length) u.voice = voices[persona.id % voices.length];
  u.lang = voices[0]?.lang ?? code;
  const mod = EMO_MOD[emotion] ?? { pitch: 1, rate: 1 };
  u.pitch = Math.max(0.1, Math.min(2, persona.voice.pitch * mod.pitch));
  u.rate = Math.max(0.5, Math.min(2.2, persona.voice.rate * mod.rate * speed));
  current = u;
  const words = text.split(/\s+/).length;
  return new Promise((resolve) => {
    const safety = setTimeout(resolve, (words / 2) * 1000 / speed + 4000);
    u.onend = u.onerror = () => { clearTimeout(safety); resolve(); };
    synth.speak(u);
  });
}

export function stopSpeaking() {
  if (ttsAvailable()) window.speechSynthesis.cancel();
  current = null;
}

export function pauseSpeaking(paused: boolean) {
  if (!ttsAvailable() || !current) return;
  if (paused) window.speechSynthesis.pause();
  else window.speechSynthesis.resume();
}
