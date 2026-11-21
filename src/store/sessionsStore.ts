import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { SessionConfig, SessionRecap, SessionRecord, SessionStats, Turn } from '../debate/types';

const MAX_SESSIONS = 40;

export function computeStats(turns: Turn[]): SessionStats {
  return {
    peakTension: Math.max(0, ...turns.map(t => t.tension)),
    interruptions: turns.filter(t => t.kind === 'interruption').length,
    factChecks: turns.filter(t => (t.kind === 'correction' || t.kind === 'critique') && t.factCheck && t.factCheck.verdict !== 'correct').length,
    warnings: turns.filter(t => t.kind === 'warning').length,
    userInterjections: turns.filter(t => t.kind === 'user').length,
    refusals: turns.filter(t => t.decision === 'refuse').length,
    topicStrikes: turns.filter(t => t.kind === 'topic_warning' || t.kind === 'stop').length,
  };
}

/** Mood snapshots are only needed live; drop them to keep localStorage small. */
const slim = (turns: Turn[]): Turn[] => turns.map(t => ({ ...t, moodSnapshot: {} }));

interface SessionsState {
  sessions: SessionRecord[]; // newest first
  create: (config: SessionConfig) => string;
  update: (id: string, patch: Partial<SessionRecord>) => void;
  setRecap: (id: string, recap: SessionRecap) => void;
  remove: (id: string) => void;
  get: (id: string) => SessionRecord | undefined;
}

export const useSessions = create<SessionsState>()(
  persist(
    (set, get) => ({
      sessions: [],
      create: (config) => {
        const id = `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        const rec: SessionRecord = {
          id, createdAt: Date.now(), updatedAt: Date.now(), config,
          status: 'in_progress',
          progress: { phase: 'Opening', round: 0, percent: 0 },
          scores: { pro: 0, con: 0 }, verdict: null, turns: [], stats: computeStats([]),
        };
        set(s => ({ sessions: [rec, ...s.sessions].slice(0, MAX_SESSIONS) }));
        return id;
      },
      update: (id, patch) => set(s => ({
        sessions: s.sessions.map(r => (r.id === id
          ? { ...r, ...patch, turns: patch.turns ? slim(patch.turns) : r.turns, updatedAt: Date.now() }
          : r)),
      })),
      setRecap: (id, recap) => set(s => ({ sessions: s.sessions.map(r => (r.id === id ? { ...r, recap } : r)) })),
      remove: (id) => set(s => ({ sessions: s.sessions.filter(r => r.id !== id) })),
      get: (id) => get().sessions.find(r => r.id === id),
    }),
    {
      name: 'debate-arena-sessions',
      version: 1,
      // A session still "in progress" after a page reload can't be resumed → mark it unfinished.
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        state.sessions = state.sessions.map(r => (r.status === 'in_progress' ? { ...r, status: 'abandoned' } : r));
      },
    },
  ),
);
