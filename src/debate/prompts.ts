import type { JsonSchema, LLMRequest } from '../llm/types';
import { EmotionModel } from './EmotionModel';
import { sideLabel } from './roster';
import { EMOTIONS, Mastery, Persona, Turn, TurnKind } from './types';

const baseProps: Record<string, JsonSchema> = {
  speech: { type: 'string', description: 'What you say out loud.' },
  emotion: { type: 'string', enum: [...EMOTIONS], description: 'Your dominant emotion while saying it.' },
  intensity: { type: 'number', description: '0.0 (mild) to 1.0 (overwhelming).' },
  target: { type: 'string', description: 'Exact name of the person you are mainly addressing/attacking, or "" if nobody.' },
  attack_level: { type: 'integer', description: '0 = neutral, 1 = pointed disagreement, 2 = sharp attack, 3 = harsh/personal (risks a warning).' },
  inner_thought: { type: 'string', description: 'One private sentence you would never say out loud.' },
};
const baseReq = ['speech', 'emotion', 'intensity', 'target', 'attack_level', 'inner_thought'];

export const SCHEMA_SPEECH: JsonSchema = { type: 'object', properties: baseProps, required: baseReq };

export const SCHEMA_FACTCHECK: JsonSchema = {
  type: 'object',
  properties: {
    ...baseProps,
    claim_checked: { type: 'string', description: 'The specific claim or argument you are evaluating (short quote/paraphrase).' },
    verdict: { type: 'string', enum: ['correct', 'misleading', 'false', 'weak_logic'] },
  },
  required: [...baseReq, 'claim_checked', 'verdict'],
};

export const SCHEMA_RULING: JsonSchema = {
  type: 'object',
  properties: {
    ...baseProps,
    round_winner: { type: 'string', enum: ['pro', 'con', 'tie'] },
    pro_score: { type: 'integer', description: '0-10 for Team Pro this round.' },
    con_score: { type: 'integer', description: '0-10 for Team Con this round.' },
  },
  required: [...baseReq, 'round_winner', 'pro_score', 'con_score'],
};

const scoreObj: JsonSchema = {
  type: 'object',
  properties: {
    argument: { type: 'integer' }, evidence: { type: 'integer' }, rebuttal: { type: 'integer' }, conduct: { type: 'integer' },
  },
  required: ['argument', 'evidence', 'rebuttal', 'conduct'],
};

export const SCHEMA_VERDICT: JsonSchema = {
  type: 'object',
  properties: {
    ...baseProps,
    winner: { type: 'string', enum: ['pro', 'con'] },
    pro_scores: { ...scoreObj, description: 'Each 0-10.' },
    con_scores: { ...scoreObj, description: 'Each 0-10.' },
    mvp: { type: 'string', description: 'Name of the single best debater.' },
    best_moment: { type: 'string', description: 'One sentence describing the decisive moment.' },
  },
  required: [...baseReq, 'winner', 'pro_scores', 'con_scores', 'mvp', 'best_moment'],
};

export const SCHEMA_RESPONSE: JsonSchema = {
  type: 'object',
  properties: {
    decision: { type: 'string', enum: ['accept', 'refuse'], description: 'accept = engage with the interjection; refuse = decline to yield / dismiss it.' },
    ...baseProps,
  },
  required: ['decision', ...baseReq],
};

export const SCHEMA_TOPIC: JsonSchema = {
  type: 'object',
  properties: {
    on_topic: { type: 'boolean', description: 'true if the statement is relevant to the motion.' },
    severity: { type: 'string', enum: ['none', 'minor', 'major'], description: 'none = on topic; minor = drifting; major = clearly about something else.' },
    reason: { type: 'string', description: 'One short sentence.' },
  },
  required: ['on_topic', 'severity', 'reason'],
};

export const SCHEMA_STOP: JsonSchema = {
  type: 'object',
  properties: {
    ...baseProps,
    mvp: { type: 'string', description: 'Name of the best debater so far.' },
    best_moment: { type: 'string', description: 'One sentence.' },
  },
  required: [...baseReq, 'mvp', 'best_moment'],
};

export const SCHEMA_RECAP: JsonSchema = {
  type: 'object',
  properties: {
    recap_en: { type: 'string', description: 'Recap in English, 90-150 words.' },
    recap_id: { type: 'string', description: 'The same recap in Bahasa Indonesia.' },
    key_points_en: { type: 'array', items: { type: 'string' }, description: '3-5 short bullet points in English.' },
    key_points_id: { type: 'array', items: { type: 'string' }, description: 'The same bullet points in Bahasa Indonesia.' },
  },
  required: ['recap_en', 'recap_id', 'key_points_en', 'key_points_id'],
};

const MASTERY_TEXT: Record<Mastery, string> = {
  novice: 'KNOWLEDGE: NOVICE. You only know surface-level, popular-media takes on this topic. You argue from gut feeling, anecdotes and slogans. You sometimes state numbers or "facts" confidently that are exaggerated, outdated or simply wrong — and you do not realize it. Never mention that you are a novice.',
  intermediate: 'KNOWLEDGE: INTERMEDIATE. You know the main arguments and some real facts, but you are fuzzy on specifics and occasionally over-generalize or round numbers in your favour.',
  expert: 'KNOWLEDGE: EXPERT. You have deep, accurate knowledge: specific mechanisms, real studies, real data, historical precedents. You spot weak or false claims instantly and exploit them.',
  scholar: 'KNOWLEDGE: SCHOLAR. You know this field better than anyone on stage. You notice every factual error, exaggeration, cherry-pick and logical fallacy, and you can state the correct information precisely.',
};

const EMOTION_GUIDE: Record<string, string> = {
  calm: 'composed and controlled',
  confident: 'assertive, sure of yourself',
  smug: 'condescending, enjoying your advantage',
  happy: 'upbeat, pleased',
  amused: 'finding the opponents a little ridiculous',
  surprised: 'caught off guard',
  nervous: 'shaky, hedging, a few filler words ("uh", "I mean")',
  defensive: 'justifying yourself, pushing back',
  frustrated: 'exasperated, clipped sentences',
  angry: 'heated — short, sharp sentences, maybe an exclamation, but no slurs or threats',
  embarrassed: 'flustered, trying to recover face',
  sad: 'deflated, discouraged',
};

export interface PromptContext {
  topic: string;
  language: string;
  roster: Persona[];
  emotions: EmotionModel;
  history: Turn[];
  phase: string;
  round: number;
  totalRounds: number;
  /** How many recent turns to include verbatim (default 10). */
  window?: number;
}

function label(p: Persona) {
  return `${p.name} (${sideLabel(p.side)}, ${p.role})`;
}

function transcript(ctx: PromptContext, maxTurns = ctx.window ?? 10): string {
  const nameOf = (id: number) => ctx.roster.find(p => p.id === id)?.name ?? '?';
  const lines = ctx.history.slice(-maxTurns).map(t => {
    const tag = t.kind === 'interruption' ? ' [INTERRUPTING]'
      : t.kind === 'warning' || t.kind === 'topic_warning' ? ' [WARNING]'
        : t.kind === 'correction' ? ' [FACT-CHECK]'
          : t.kind === 'user' ? (t.userMode === 'interrupt' ? ' [AUDIENCE INTERRUPTION]' : ' [AUDIENCE COMMENT]')
            : t.decision === 'refuse' ? ' [REFUSED TO YIELD]' : '';
    const to = t.targetId !== null ? ` → ${nameOf(t.targetId)}` : '';
    return `- ${nameOf(t.speakerId)}${tag}${to} (${t.emotion}): ${t.text}`;
  });
  return lines.length ? lines.join('\n') : '(nothing has been said yet)';
}

function tensionWord(t: number) {
  return t > 80 ? 'EXPLOSIVE' : t > 60 ? 'heated' : t > 40 ? 'tense' : t > 20 ? 'warming up' : 'calm';
}

export function systemPrompt(p: Persona, ctx: PromptContext): string {
  const stance = p.side === 'pro'
    ? `You are on TEAM PRO: you argue IN FAVOUR of the motion.`
    : p.side === 'con'
      ? `You are on TEAM CON: you argue AGAINST the motion.`
      : p.side === 'jury'
        ? `You are the JURY and MODERATOR. You are neutral, but strict. You run the debate, keep order, and judge.`
        : `You are a member of the AUDIENCE with more expertise than the debaters. You are invited to fact-check and criticise BOTH teams honestly.`;
  const others = ctx.roster.filter(o => o.id !== p.id).map(label).join('; ');
  return [
    `You are ${p.name}, ${p.role}, in a live, televised, high-stakes debate.`,
    `MOTION: "${ctx.topic}"`,
    `SIDES: Team Pro argues FOR the motion (they want "${ctx.topic}" to be accepted). Team Con argues AGAINST it.`,
    stance,
    `PERSONALITY: ${p.personality}`,
    `SPEAKING STYLE: ${p.speakingStyle}`,
    MASTERY_TEXT[p.mastery],
    `Other people in the room: ${others}.`,
    `STAY ON THE MOTION: the jury penalises — and may stop the debate — when debaters drift into unrelated subjects.`,
    `RULES OF PLAY: Stay fully in character as a human. This is a real debate with real stakes and real tension — do not be polite for politeness' sake. Respond to what was actually said, name people, quote them, point out contradictions. Let your current emotion visibly shape your words. No slurs, no threats, no hate speech. Never mention being an AI, a prompt, or JSON.`,
    `LANGUAGE: Write "speech" and "inner_thought" in ${ctx.language}.`,
    `OUTPUT: Reply with a single JSON object only.`,
  ].join('\n');
}

export const WORD_LIMITS: Record<TurnKind, string> = {
  intro: '50-80 words',
  opening: '70-100 words',
  rebuttal: '50-85 words',
  interruption: 'at most 30 words — you are cutting in',
  comeback: 'at most 35 words — a fast retort',
  correction: '35-60 words',
  warning: 'at most 35 words',
  ruling: '40-65 words',
  critique: '50-75 words',
  reply: 'at most 40 words',
  closing: '60-90 words',
  verdict: '80-120 words',
  user: '',
  response: 'at most 45 words',
  topic_warning: 'at most 35 words',
  stop: '50-80 words',
};

/** Cheap relevance check by the jury (no speech). */
export function buildTopicCheck(jury: Persona, speaker: Persona, text: string, ctx: PromptContext): LLMRequest {
  return {
    system: `You are ${jury.name}, a strict but fair debate judge. You only judge relevance. Reply with a single JSON object only.`,
    prompt: [
      `MOTION: "${ctx.topic}"`,
      `STATEMENT by ${speaker.name}: "${text}"`,
      ``,
      `Is this statement about the motion? Arguments, evidence, analogies, rebuttals and even personal attacks made IN THE CONTEXT of the motion are ON topic.`,
      `Emotional appeals, values, rhetoric, insults about the opponents' arguments, or answering a question are still ON topic as long as the SUBJECT is still the subject of the motion.`,
      `It is OFF topic only if it mainly talks about a different subject (e.g. sports, the speaker's weekend, movies, unrelated politics) without tying it back to the motion.`,
      `severity "major" = almost entirely about a different subject; "minor" = a noticeable tangent. When in doubt, answer on_topic true.`,
      `JSON fields: on_topic (boolean), severity (none|minor|major), reason (one short sentence in English).`,
    ].join('\n'),
    schema: SCHEMA_TOPIC,
    requiredKey: 'on_topic',
    temperature: 0.2,
    maxTokens: 160,
  };
}

export function buildRequest(
  p: Persona,
  ctx: PromptContext,
  kind: TurnKind,
  task: string,
  schema: JsonSchema,
): LLMRequest {
  const nameOf = (id: number) => ctx.roster.find(o => o.id === id)?.name ?? '?';
  const mood = ctx.emotions.moods[p.id];
  const tension = ctx.emotions.tension();
  const grudge = ctx.emotions.grudgeText(p.id, nameOf);

  const prompt = [
    `PHASE: ${ctx.phase}${ctx.round > 0 ? ` (round ${ctx.round} of ${ctx.totalRounds})` : ''}`,
    `ROOM TENSION: ${tension}/100 (${tensionWord(tension)}).`,
    `YOUR CURRENT STATE: feeling ${mood.emotion.toUpperCase()} (intensity ${mood.intensity.toFixed(2)}), stress ${mood.stress.toFixed(2)}/1 — ${EMOTION_GUIDE[mood.emotion] ?? ''}.`,
    grudge,
    ``,
    `RECENT TRANSCRIPT:`,
    transcript(ctx),
    ``,
    `YOUR TASK: ${task}`,
    `LENGTH: ${WORD_LIMITS[kind]}.`,
    ``,
    `JSON fields: speech, emotion (one of: ${EMOTIONS.join(', ')}), intensity (0-1), target (exact name or ""), attack_level (0-3), inner_thought` +
      (schema === SCHEMA_FACTCHECK ? ', claim_checked, verdict (correct|misleading|false|weak_logic)' : '') +
      (schema === SCHEMA_RULING ? ', round_winner (pro|con|tie), pro_score (0-10), con_score (0-10)' : '') +
      (schema === SCHEMA_RESPONSE ? ', decision (accept|refuse)' : '') +
      (schema === SCHEMA_STOP ? ', mvp (name), best_moment' : '') +
      (schema === SCHEMA_VERDICT ? ', winner (pro|con), pro_scores {argument,evidence,rebuttal,conduct}, con_scores {…} (each 0-10), mvp (name), best_moment' : '') +
      '.',
  ].filter(Boolean).join('\n');

  const short: TurnKind[] = ['interruption', 'comeback', 'warning', 'reply', 'response', 'topic_warning'];
  const maxTokens = kind === 'verdict' ? 900 : short.includes(kind) ? 320 : 600;
  return { system: systemPrompt(p, ctx), prompt, schema, maxTokens, temperature: p.side === 'jury' ? 0.7 : 0.95 };
}
