import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { DEFAULT_ROSTER, PRESET_ASSIGNMENTS } from '../debate/roster';
import { OffTopicPolicy, Persona, ProviderId, SessionConfig } from '../debate/types';
import { GEMINI_DEFAULT_MODEL, GEMINI_SEED_MODELS } from '../llm/providers/GeminiProvider';

export type UiLang = 'en' | 'id';

export interface SettingsState {
  // v2 session config
  title: string;
  offTopicPolicy: OffTopicPolicy;
  allowUserInterjections: boolean;
  userName: string;
  uiLang: UiLang;

  topic: string;
  rounds: number;
  language: string;
  tts: boolean;
  directorCam: boolean;

  ollamaBaseUrl: string;
  ollamaModel: string;
  ollamaModels: string[];

  geminiApiKey: string;
  geminiModel: string;
  geminiModels: string[];
  /** Max Gemini requests per minute (client-side limiter, keeps free tier happy). */
  geminiRpm: number;

  assignments: Record<number, ProviderId>;
  roster: Persona[];

  /** Models that returned "not found / deprecated" — skipped by the router. Key: `provider:model`. */
  deadModels: string[];

  set: (patch: Partial<SettingsState>) => void;
  setAssignment: (id: number, p: ProviderId) => void;
  applyPreset: (name: keyof typeof PRESET_ASSIGNMENTS) => void;
  updatePersona: (id: number, patch: Partial<Persona>) => void;
  resetRoster: () => void;
  markDead: (key: string) => void;
  clearDead: () => void;
  /** Snapshot of the current settings as an immutable session config. */
  toConfig: () => SessionConfig;
  /** Load a previous session's config into the form (re-run / duplicate). */
  loadConfig: (c: SessionConfig) => void;
}

export const useSettings = create<SettingsState>()(
  persist(
    (set, get) => ({
      title: '',
      offTopicPolicy: 'normal',
      allowUserInterjections: true,
      userName: '',
      uiLang: 'en',

      topic: '',
      rounds: 2,
      language: 'English',
      tts: false,
      directorCam: true,

      ollamaBaseUrl: '/ollama',
      ollamaModel: 'qwen3.5:latest',
      ollamaModels: [],

      geminiApiKey: '',
      geminiModel: GEMINI_DEFAULT_MODEL,
      geminiModels: GEMINI_SEED_MODELS,
      geminiRpm: 10,

      assignments: { ...PRESET_ASSIGNMENTS.recommended },
      roster: DEFAULT_ROSTER,
      deadModels: [],

      set: (patch) => set(patch),
      setAssignment: (id, p) => set((s) => ({ assignments: { ...s.assignments, [id]: p } })),
      applyPreset: (name) => set({ assignments: { ...PRESET_ASSIGNMENTS[name] } }),
      updatePersona: (id, patch) => set((s) => ({ roster: s.roster.map(p => (p.id === id ? { ...p, ...patch } : p)) })),
      resetRoster: () => set({ roster: DEFAULT_ROSTER }),
      markDead: (key) => set((s) => (s.deadModels.includes(key) ? s : { deadModels: [...s.deadModels, key] })),
      clearDead: () => set({ deadModels: [] }),
      toConfig: () => {
        const s = get();
        return {
          title: s.title.trim() || s.topic.trim().slice(0, 60),
          topic: s.topic.trim(),
          rounds: s.rounds,
          language: s.language || 'English',
          offTopicPolicy: s.offTopicPolicy,
          allowUserInterjections: s.allowUserInterjections,
          userName: s.userName.trim() || (s.uiLang === 'id' ? 'Penonton' : 'Audience member'),
          assignments: { ...s.assignments },
          roster: JSON.parse(JSON.stringify(s.roster)),
          geminiModel: s.geminiModel,
          ollamaModel: s.ollamaModel,
        };
      },
      loadConfig: (c) => set({
        title: c.title, topic: c.topic, rounds: c.rounds, language: c.language,
        offTopicPolicy: c.offTopicPolicy, allowUserInterjections: c.allowUserInterjections, userName: c.userName,
        assignments: { ...c.assignments }, roster: JSON.parse(JSON.stringify(c.roster)),
      }),
    }),
    {
      name: 'debate-arena-settings',
      version: 3,
      migrate: (state: any, version) => {
        let s = { ...state };
        // v2: Gemini restricted to free flash-lite models, default gemini-3.1-flash-lite.
        if (version < 2) s = { ...s, geminiModel: GEMINI_DEFAULT_MODEL, geminiModels: GEMINI_SEED_MODELS, geminiRpm: 10 };
        // v3: session config fields.
        if (version < 3) s = { title: '', offTopicPolicy: 'normal', allowUserInterjections: true, userName: '', uiLang: 'en', ...s };
        return s;
      },
    },
  ),
);
