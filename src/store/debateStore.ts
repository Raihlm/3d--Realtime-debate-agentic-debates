import { create } from 'zustand';
import { AgentMood, ModelLogEntry, ModelUsage, Persona, ProviderId, SessionConfig, Turn, VerdictData } from '../debate/types';

export type DebateStatus = 'setup' | 'running' | 'paused' | 'finished' | 'error';

export interface ProviderHealth {
  status: 'unknown' | 'ok' | 'offline' | 'auth' | 'cooldown';
  detail: string;
  until?: number;
}

export interface BubbleState {
  speakerId: number;
  text: string;      // revealed portion
  full: string;
  kind: Turn['kind'];
  done: boolean;
}

interface DebateState {
  status: DebateStatus;
  errorMessage: string | null;
  phase: string;
  round: number;
  totalRounds: number;

  turns: Turn[];          // turns that have started playing
  moods: Record<number, AgentMood>;
  tension: number;        // 0..100
  momentum: number;       // -1 (con) .. +1 (pro)
  scores: { pro: number; con: number };
  warnings: Record<number, number>;
  verdict: VerdictData | null;

  // v2
  sessionId: string | null;
  config: SessionConfig | null;
  /** Roster of the running session + the human user. */
  cast: Persona[];
  progress: number;
  stopReason: string | null;
  /** A user interjection is waiting for the agent's answer. */
  awaitingUser: boolean;

  currentSpeakerId: number | null;
  currentTargetId: number | null;
  thinkingId: number | null; // agent whose turn is being generated
  bubble: BubbleState | null;

  speed: number;
  showThoughts: boolean;
  selectedId: number | null;

  modelLog: ModelLogEntry[];
  agentModel: Record<number, ModelUsage>;
  health: Record<ProviderId, ProviderHealth>;

  set: (patch: Partial<DebateState>) => void;
  pushTurn: (t: Turn) => void;
  log: (e: Omit<ModelLogEntry, 'id' | 'ts'>) => void;
  setHealth: (p: ProviderId, h: ProviderHealth) => void;
  reset: () => void;
}

let logId = 0;

const initial = {
  status: 'setup' as DebateStatus,
  errorMessage: null,
  phase: 'Waiting for topic',
  round: 0,
  totalRounds: 2,
  turns: [],
  moods: {},
  tension: 10,
  momentum: 0,
  scores: { pro: 0, con: 0 },
  warnings: {},
  verdict: null,
  sessionId: null,
  config: null,
  cast: [] as Persona[],
  progress: 0,
  stopReason: null,
  awaitingUser: false,
  currentSpeakerId: null,
  currentTargetId: null,
  thinkingId: null,
  bubble: null,
};

export const useDebate = create<DebateState>()((set) => ({
  ...initial,
  speed: 1,
  showThoughts: false,
  selectedId: null,
  modelLog: [],
  agentModel: {},
  health: {
    gemini: { status: 'unknown', detail: 'Not checked' },
    ollama: { status: 'unknown', detail: 'Not checked' },
  },

  set: (patch) => set(patch),
  pushTurn: (t) => set((s) => ({ turns: [...s.turns, t] })),
  log: (e) => set((s) => ({ modelLog: [...s.modelLog.slice(-199), { ...e, id: ++logId, ts: Date.now() }] })),
  setHealth: (p, h) => set((s) => ({ health: { ...s.health, [p]: h } })),
  reset: () => set({ ...initial, agentModel: {}, modelLog: [] }),
}));
