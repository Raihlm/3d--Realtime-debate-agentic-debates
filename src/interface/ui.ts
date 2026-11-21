import { userPersona } from '../debate/roster';
import { Emotion, Mastery, Persona, Turn } from '../debate/types';
import { useDebate } from '../store/debateStore';
import { useSettings } from '../store/settingsStore';

export const EMOJI: Record<Emotion, string> = {
  calm: '😌', confident: '😎', smug: '😏', happy: '😄', amused: '😆', surprised: '😲',
  nervous: '😰', defensive: '😒', frustrated: '😤', angry: '😡', embarrassed: '😳', sad: '😞',
};

export const EMO_COLOR: Record<Emotion, string> = {
  calm: '#5eead4', confident: '#60a5fa', smug: '#a78bfa', happy: '#facc15', amused: '#fbbf24', surprised: '#f0abfc',
  nervous: '#cbd5e1', defensive: '#fb923c', frustrated: '#f97316', angry: '#ef4444', embarrassed: '#f472b6', sad: '#94a3b8',
};

export const MASTERY_LABEL: Record<Mastery, string> = {
  novice: 'Novice', intermediate: 'Intermediate', expert: 'Expert', scholar: 'Scholar',
};

export const SIDE_COLOR: Record<string, string> = {
  pro: '#5b8cff', con: '#ff8a4c', jury: '#e2b54a', audience: '#7fb08e',
};

export function tensionColor(t: number): string {
  const k = Math.max(0, Math.min(1, t / 100));
  const r = Math.round(56 + (255 - 56) * k), g = Math.round(195 + (45 - 195) * k), b = Math.round(176 + (45 - 176) * k);
  return `rgb(${r},${g},${b})`;
}

export function tensionLabel(t: number): string {
  return t > 80 ? 'Explosive' : t > 60 ? 'Heated' : t > 40 ? 'Tense' : t > 20 ? 'Warming up' : 'Calm';
}

export const KIND_LABEL: Partial<Record<Turn['kind'], string>> = {
  intro: 'Opens', opening: 'Opening', rebuttal: 'Rebuttal', interruption: 'Interrupts!', comeback: 'Fires back',
  correction: 'Fact-check', warning: 'Warning', ruling: 'Round ruling', critique: 'Critique', reply: 'Responds',
  closing: 'Closing', verdict: 'Final verdict',
  user: 'From the audience', response: 'Responds', topic_warning: 'Off-topic!', stop: 'Stops the debate',
};

/** Cast of the running session (incl. the human user), or the configured roster when idle. */
export function useCast(): Persona[] {
  const cast = useDebate(s => s.cast);
  const roster = useSettings(s => s.roster);
  const userName = useSettings(s => s.userName);
  return cast.length ? cast : [...roster, userPersona(userName)];
}

export function exportTranscript(topic: string, roster: Persona[], turns: Turn[]): string {
  const name = (id: number | null) => (id === null ? '' : roster.find(p => p.id === id)?.name ?? '?');
  const lines = [`# Debate: ${topic}`, '', `_Exported ${new Date().toLocaleString()}_`, ''];
  let phase = '';
  for (const t of turns) {
    const ph = t.round ? `${t.phase} — Round ${t.round}` : t.phase;
    if (ph !== phase) { phase = ph; lines.push(`## ${ph}`, ''); }
    const extra = t.factCheck ? ` _(verdict: ${t.factCheck.verdict})_`
      : t.ruling ? ` _(Pro ${t.ruling.pro} – Con ${t.ruling.con})_`
        : t.decision ? ` _(${t.decision === 'accept' ? 'accepted' : 'REFUSED'})_`
          : t.offTopic ? ` _(off-topic strike ${t.offTopic.strike}${t.offTopic.maxStrikes > 0 ? `/${t.offTopic.maxStrikes}` : ''}: ${t.offTopic.reason})_` : '';
    lines.push(`**${name(t.speakerId)}** · ${KIND_LABEL[t.kind] ?? t.kind}${t.targetId !== null ? ` → ${name(t.targetId)}` : ''} · ${EMOJI[t.emotion]} ${t.emotion}${extra}`);
    lines.push('', `> ${t.text}${t.cutShort ? ' *(interrupted)*' : ''}`, '');
    if (t.thought) lines.push(`_Inner thought: ${t.thought}_`, '');
    if (t.model) lines.push(`<sub>${t.model.provider}/${t.model.model}${t.model.fallback ? ' (fallback)' : ''} · ${t.model.latencyMs} ms</sub>`, '');
  }
  return lines.join('\n');
}

export function download(filename: string, text: string) {
  const blob = new Blob([text], { type: 'text/markdown' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
