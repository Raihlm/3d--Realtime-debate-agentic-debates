export type Side = 'pro' | 'con' | 'jury' | 'audience';
export type Mastery = 'novice' | 'intermediate' | 'expert' | 'scholar';
export type ProviderId = 'gemini' | 'ollama';

export const EMOTIONS = [
  'calm', 'confident', 'smug', 'happy', 'amused', 'surprised',
  'nervous', 'defensive', 'frustrated', 'angry', 'embarrassed', 'sad',
] as const;
export type Emotion = typeof EMOTIONS[number];

export interface Persona {
  /** Also the 3D instance index. */
  id: number;
  name: string;
  side: Side;
  role: string;
  personality: string;
  speakingStyle: string;
  mastery: Mastery;
  /** 0 = unflappable, 1 = explodes easily. */
  volatility: number;
  baselineEmotion: Emotion;
  color: string;
  voice: { pitch: number; rate: number };
}

export interface AgentMood {
  emotion: Emotion;
  intensity: number; // 0..1
  stress: number;    // 0..1
}

export type TurnKind =
  | 'intro'
  | 'opening'
  | 'rebuttal'
  | 'interruption'
  | 'comeback'
  | 'correction'
  | 'warning'
  | 'ruling'
  | 'critique'
  | 'reply'
  | 'closing'
  | 'verdict'
  // v2
  | 'user'           // the human audience member speaks
  | 'response'       // an agent accepts/refuses an interjection
  | 'topic_warning'  // jury: back to the motion
  | 'stop';          // jury stops the debate (off-topic)

export type FactVerdict = 'correct' | 'misleading' | 'false' | 'weak_logic';

export interface TeamScores { argument: number; evidence: number; rebuttal: number; conduct: number }

export interface VerdictData {
  winner: 'pro' | 'con';
  pro: TeamScores;
  con: TeamScores;
  mvp: string;
  bestMoment: string;
}

export interface ModelUsage {
  provider: ProviderId;
  model: string;
  fallback: boolean;
  hops: string[];
  latencyMs: number;
}

export interface Turn {
  id: number;
  kind: TurnKind;
  phase: string;
  round: number;
  speakerId: number;
  targetId: number | null;
  text: string;
  thought: string;
  emotion: Emotion;
  intensity: number;
  attackLevel: number;
  /** Extra payload depending on kind. */
  factCheck?: { claim: string; verdict: FactVerdict };
  ruling?: { winner: 'pro' | 'con' | 'tie'; pro: number; con: number };
  verdict?: VerdictData;
  /** Mood of every agent after this turn's effects — applied when the turn starts playing. */
  moodSnapshot: Record<number, AgentMood>;
  tension: number;
  momentum: number;
  model: ModelUsage | null;
  /** True when the player should cut this speech short because the next turn interrupts it. */
  cutShort?: boolean;
  /** v2: agent's choice when interrupted / addressed by the audience. */
  decision?: 'accept' | 'refuse';
  /** v2: for kind 'user'. */
  userMode?: 'interrupt' | 'comment';
  /** v2: jury topic enforcement. */
  /** maxStrikes 0 = unlimited (lenient policy). */
  offTopic?: { offenderId: number; strike: number; maxStrikes: number; reason: string };
  /** v2: overall script progress 0..100 after this turn. */
  progress?: number;
}

export type OffTopicPolicy = 'strict' | 'normal' | 'lenient';

export interface SessionConfig {
  title: string;
  topic: string;
  rounds: number;
  language: string;
  offTopicPolicy: OffTopicPolicy;
  allowUserInterjections: boolean;
  userName: string;
  assignments: Record<number, ProviderId>;
  roster: Persona[];
  geminiModel: string;
  ollamaModel: string;
}

export type SessionStatus = 'in_progress' | 'finished' | 'stopped' | 'abandoned';

export interface SessionRecap {
  en: string;
  id: string;
  pointsEn: string[];
  pointsId: string[];
  generatedAt: number;
  model: string;
  /** Status at the time the recap was generated. */
  status: SessionStatus;
}

export interface SessionStats {
  peakTension: number;
  interruptions: number;
  factChecks: number;
  warnings: number;
  userInterjections: number;
  refusals: number;
  topicStrikes: number;
}

export interface SessionRecord {
  id: string;
  createdAt: number;
  updatedAt: number;
  config: SessionConfig;
  status: SessionStatus;
  progress: { phase: string; round: number; percent: number };
  scores: { pro: number; con: number };
  verdict: VerdictData | null;
  stopReason?: string;
  turns: Turn[];
  stats: SessionStats;
  recap?: SessionRecap;
}

export interface ModelLogEntry {
  id: number;
  ts: number;
  agentId: number;
  provider: ProviderId;
  model: string;
  ok: boolean;
  latencyMs: number;
  note: string;
}
