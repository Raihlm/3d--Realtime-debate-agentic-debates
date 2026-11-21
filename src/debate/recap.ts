import { modelRouter } from '../llm/ModelRouter';
import { useSessions } from '../store/sessionsStore';
import { SCHEMA_RECAP } from './prompts';
import { JURY_ID, userPersona } from './roster';
import { SessionRecap, SessionRecord } from './types';

export const RECAP_LOG_ID = -3;

const STATUS_TEXT: Record<SessionRecord['status'], string> = {
  in_progress: 'still in progress',
  finished: 'finished normally with a verdict',
  stopped: 'STOPPED early by the jury because a team went off-topic',
  abandoned: 'unfinished (the session was ended before the verdict)',
};

/**
 * Generate an English + Indonesian recap of a session (finished or not) and store it.
 * Uses the jury's assigned provider, with the usual fallback chain.
 */
export async function generateRecap(rec: SessionRecord): Promise<SessionRecap> {
  const cast = [...rec.config.roster, userPersona(rec.config.userName)];
  const name = (id: number | null) => (id === null ? '' : cast.find(p => p.id === id)?.name ?? '?');
  const lines = rec.turns.map(t => {
    const extra = t.decision ? ` [${t.decision}]` : t.factCheck ? ` [fact-check: ${t.factCheck.verdict}]` : t.kind === 'topic_warning' ? ' [off-topic warning]' : '';
    return `- ${name(t.speakerId)} (${t.kind}${t.targetId !== null ? ` → ${name(t.targetId)}` : ''})${extra}: ${t.text.slice(0, 220)}`;
  });
  const v = rec.verdict;
  const prompt = [
    `MOTION: "${rec.config.topic}"`,
    `STATUS: the debate is ${STATUS_TEXT[rec.status]}. Progress: ${rec.progress.percent}% (last phase: ${rec.progress.phase}${rec.progress.round ? ` round ${rec.progress.round}` : ''}).`,
    `ROUND SCORES: Team Pro ${rec.scores.pro}, Team Con ${rec.scores.con}.`,
    v ? `VERDICT: ${v.winner === 'pro' ? 'Team Pro' : 'Team Con'} won. MVP: ${v.mvp}.` : 'VERDICT: none yet.',
    rec.stopReason ? `STOP REASON: ${rec.stopReason}` : '',
    `TEAM PRO (for the motion): ${rec.config.roster.filter(p => p.side === 'pro').map(p => p.name).join(', ')}. TEAM CON (against): ${rec.config.roster.filter(p => p.side === 'con').map(p => p.name).join(', ')}.`,
    ``,
    `TRANSCRIPT:`,
    lines.join('\n') || '(no turns)',
    ``,
    `Write a neutral, journalistic recap of this debate session: the main arguments of each side, the turning points (interruptions, fact-checks, warnings, audience interjections, refusals), the emotional temperature, and the outcome or how far it got if unfinished.`,
    `Give it in English (recap_en, key_points_en) AND in Bahasa Indonesia (recap_id, key_points_id). JSON only.`,
  ].filter(Boolean).join('\n');

  const res = await modelRouter.generateJSON(
    RECAP_LOG_ID,
    rec.config.assignments[JURY_ID] ?? 'ollama',
    {
      system: 'You are a debate journalist writing session recaps. Reply with a single JSON object only.',
      prompt,
      schema: SCHEMA_RECAP,
      requiredKey: 'recap_en',
      temperature: 0.4,
      maxTokens: 1400,
    },
  );
  const d = res.data;
  const arr = (x: any) => (Array.isArray(x) ? x.map(String).slice(0, 6) : []);
  const recap: SessionRecap = {
    en: String(d.recap_en ?? ''),
    id: String(d.recap_id ?? d.recap_en ?? ''),
    pointsEn: arr(d.key_points_en),
    pointsId: arr(d.key_points_id),
    generatedAt: Date.now(),
    model: `${res.usage.provider}/${res.usage.model}`,
    status: rec.status,
  };
  useSessions.getState().setRecap(rec.id, recap);
  return recap;
}
