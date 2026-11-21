import { ChevronDown, ChevronRight, Cpu, Gavel, History, Loader2, Mic, Play, RefreshCw, Sparkles, UserRound, Video, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { DEFAULT_ROSTER, sideLabel } from '../debate/roster';
import { Mastery, OffTopicPolicy, ProviderId } from '../debate/types';
import { modelRouter } from '../llm/ModelRouter';
import { useDebate } from '../store/debateStore';
import { useSettings } from '../store/settingsStore';
import { useView } from '../store/viewStore';
import { I18nKey, LangToggle, useT } from './i18n';
import { MASTERY_LABEL, SIDE_COLOR } from './ui';

const EXAMPLES = [
  'Social media does more harm than good to teenagers',
  'AI should replace human teachers in schools',
  'Nuclear power is the best path to net zero',
  'Remote work is better than working in an office',
  'Homework should be banned in primary schools',
];

const LANGS = ['English', 'Bahasa Indonesia', 'Spanish', 'French', 'German', 'Japanese'];

function HealthDot({ p }: { p: ProviderId }) {
  const h = useDebate(s => s.health[p]);
  const color = h.status === 'ok' ? 'bg-emerald-400' : h.status === 'cooldown' ? 'bg-amber-400' : h.status === 'unknown' ? 'bg-zinc-500' : 'bg-red-500';
  return (
    <span className="flex items-center gap-1.5 text-[11px] text-zinc-400 min-w-0">
      <span className={`w-2 h-2 rounded-full shrink-0 ${color}`} />
      <span className="truncate" title={h.detail}>{h.detail}</span>
    </span>
  );
}

interface Props { onStart: () => void; onHistory: () => void; onCancel?: () => void }

export const SetupModal: React.FC<Props> = ({ onStart, onHistory, onCancel }) => {
  const t = useT();
  const s = useSettings();
  const sceneReady = useView(v => v.sceneReady);
  const [checking, setChecking] = useState<ProviderId | null>(null);
  const [showRoster, setShowRoster] = useState(false);

  const check = async (p: ProviderId) => {
    setChecking(p);
    if (p === 'ollama') await modelRouter.checkOllama(); else await modelRouter.checkGemini();
    setChecking(null);
  };

  useEffect(() => { void check('ollama'); if (useSettings.getState().geminiApiKey) void check('gemini'); }, []);

  const canStart = s.topic.trim().length > 3 && sceneReady;

  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4">
      <div className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl bg-zinc-900/95 border border-white/10 shadow-2xl text-zinc-100">
        <div className="p-6 border-b border-white/10">
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2 text-violet-300 text-xs font-semibold tracking-widest uppercase"><Sparkles size={14} /> Debate Arena 3D · {t('newSession')}</div>
            <div className="ml-auto flex items-center gap-2">
              <button onClick={onHistory} className="text-xs flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10"><History size={13} /> {t('history')}</button>
              <LangToggle />
              {onCancel && <button onClick={onCancel} className="p-1 rounded hover:bg-white/10"><X size={16} /></button>}
            </div>
          </div>
          <h1 className="text-2xl font-black mt-1">{t('setTheMotion')}</h1>
          <p className="text-sm text-zinc-400 mt-1">{t('setupBlurb')}</p>
        </div>

        <div className="p-6 space-y-6">
          {/* Topic */}
          <section>
            <label className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">{t('sessionTitle')}</label>
            <input value={s.title} onChange={e => s.set({ title: e.target.value })} maxLength={80}
              placeholder="e.g. Grand Final — Season 1"
              className="mt-2 mb-4 w-full rounded-xl bg-zinc-800 border border-white/10 px-3 py-2 text-sm focus:outline-none focus:border-violet-400" />
            <label className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">{t('motion')}</label>
            <textarea
              value={s.topic}
              onChange={e => s.set({ topic: e.target.value })}
              rows={2}
              placeholder="This house believes that…"
              className="mt-2 w-full rounded-xl bg-zinc-800 border border-white/10 px-3 py-2 text-base focus:outline-none focus:border-violet-400"
            />
            <div className="flex flex-wrap gap-2 mt-2">
              {EXAMPLES.map(ex => (
                <button key={ex} onClick={() => s.set({ topic: ex })} className="text-xs px-2.5 py-1 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300">{ex}</button>
              ))}
            </div>
          </section>

          <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">{t('clashRounds')}</label>
              <select value={s.rounds} onChange={e => s.set({ rounds: +e.target.value })} className="mt-2 w-full rounded-lg bg-zinc-800 border border-white/10 px-2 py-1.5">
                {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">{t('language')}</label>
              <input list="langs" value={s.language} onChange={e => s.set({ language: e.target.value })} className="mt-2 w-full rounded-lg bg-zinc-800 border border-white/10 px-2 py-1.5" />
              <datalist id="langs">{LANGS.map(l => <option key={l} value={l} />)}</datalist>
            </div>
            <Toggle label={t('voice')} icon={<Mic size={14} />} value={s.tts} onChange={v => s.set({ tts: v })} on={t('on')} off={t('off')} />
            <Toggle label={t('directorCam')} icon={<Video size={14} />} value={s.directorCam} onChange={v => s.set({ directorCam: v })} on={t('on')} off={t('off')} />
          </section>

          {/* v2: jury topic enforcement + user participation */}
          <section className="grid sm:grid-cols-2 gap-3">
            <div className="rounded-xl bg-zinc-800/70 border border-white/10 p-3">
              <label className="text-xs font-semibold text-zinc-400 uppercase tracking-wider flex items-center gap-1"><Gavel size={14} /> {t('offTopic')}</label>
              <div className="mt-2 space-y-1">
                {(['strict', 'normal', 'lenient'] as OffTopicPolicy[]).map(pol => (
                  <label key={pol} className="flex items-center gap-2 text-xs cursor-pointer">
                    <input type="radio" name="offtopic" checked={s.offTopicPolicy === pol} onChange={() => s.set({ offTopicPolicy: pol })} className="accent-violet-400" />
                    <span className={s.offTopicPolicy === pol ? 'text-zinc-100' : 'text-zinc-400'}>{t(`offTopic_${pol}` as I18nKey)}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="rounded-xl bg-zinc-800/70 border border-white/10 p-3 space-y-2">
              <label className="text-xs font-semibold text-zinc-400 uppercase tracking-wider flex items-center gap-1"><UserRound size={14} /> {t('participation')}</label>
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input type="checkbox" checked={s.allowUserInterjections} onChange={e => s.set({ allowUserInterjections: e.target.checked })} className="accent-violet-400" />
                {t('allowUser')}
              </label>
              <input value={s.userName} onChange={e => s.set({ userName: e.target.value })} disabled={!s.allowUserInterjections} maxLength={30}
                placeholder={t('yourName')} className="w-full rounded bg-zinc-900 border border-white/10 px-2 py-1 text-xs disabled:opacity-40" />
            </div>
          </section>

          {/* Models */}
          <section>
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-400 uppercase tracking-wider"><Cpu size={14} /> {t('models')}</div>
            <div className="grid sm:grid-cols-2 gap-3 mt-2">
              <div className="rounded-xl bg-zinc-800/70 border border-white/10 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm">Local · Ollama</span>
                  <button onClick={() => check('ollama')} className="text-xs flex items-center gap-1 px-2 py-1 rounded bg-white/5 hover:bg-white/10">
                    {checking === 'ollama' ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} Test
                  </button>
                </div>
                <HealthDot p="ollama" />
                <input value={s.ollamaBaseUrl} onChange={e => s.set({ ollamaBaseUrl: e.target.value })} className="w-full rounded bg-zinc-900 border border-white/10 px-2 py-1 text-xs" title="Base URL (default /ollama is proxied by Vite to 127.0.0.1:11434)" />
                <ModelPicker value={s.ollamaModel} options={s.ollamaModels} onChange={v => s.set({ ollamaModel: v })} />
              </div>
              <div className="rounded-xl bg-zinc-800/70 border border-white/10 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm">Gemini · free tier</span>
                  <button onClick={() => check('gemini')} className="text-xs flex items-center gap-1 px-2 py-1 rounded bg-white/5 hover:bg-white/10">
                    {checking === 'gemini' ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} Test
                  </button>
                </div>
                <HealthDot p="gemini" />
                <input type="password" placeholder="Gemini API key (aistudio.google.com)" value={s.geminiApiKey} onChange={e => s.set({ geminiApiKey: e.target.value })} className="w-full rounded bg-zinc-900 border border-white/10 px-2 py-1 text-xs" />
                <div className="flex gap-2">
                  <div className="flex-1 min-w-0"><ModelPicker value={s.geminiModel} options={s.geminiModels} onChange={v => s.set({ geminiModel: v })} /></div>
                  <label className="flex items-center gap-1 text-[11px] text-zinc-400 shrink-0" title="Client-side rate limit to stay inside free-tier quotas">
                    RPM <input type="number" min={1} max={60} value={s.geminiRpm} onChange={e => s.set({ geminiRpm: Math.max(1, +e.target.value || 1) })} className="w-12 rounded bg-zinc-900 border border-white/10 px-1 py-0.5" />
                  </label>
                </div>
              </div>
            </div>
            {s.deadModels.length > 0 && (
              <div className="mt-2 text-[11px] text-zinc-400 flex flex-wrap items-center gap-2">
                Skipped as deprecated/unavailable: {s.deadModels.map(m => <code key={m} className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-300">{m}</code>)}
                <button onClick={s.clearDead} className="underline hover:text-zinc-200">reset</button>
              </div>
            )}
            <p className="text-[11px] text-zinc-500 mt-2">If an agent's model fails (deprecated, rate-limited, offline), it automatically falls back to another model of the same provider, then to the other provider.</p>
          </section>

          {/* Assignments */}
          <section>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">{t('whoUses')}</span>
              <div className="flex gap-1.5">
                {([['recommended', 'Recommended split'], ['allGemini', 'All Gemini'], ['allLocal', 'All local']] as const).map(([k, l]) => (
                  <button key={k} onClick={() => s.applyPreset(k)} className="text-[11px] px-2 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10">{l}</button>
                ))}
              </div>
            </div>
            <div className="mt-2 grid sm:grid-cols-3 gap-2">
              {s.roster.map(p => (
                <div key={p.id} className="flex items-center justify-between gap-2 rounded-lg bg-zinc-800/60 border border-white/5 px-2.5 py-1.5">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate flex items-center gap-1.5"><span className="w-2 h-2 rounded-full shrink-0" style={{ background: p.color }} />{p.name}</div>
                    <div className="text-[10px] truncate" style={{ color: SIDE_COLOR[p.side] }}>{sideLabel(p.side)} · {p.role}</div>
                  </div>
                  <div className="flex rounded-md overflow-hidden border border-white/10 shrink-0 text-[10px] font-semibold">
                    {(['gemini', 'ollama'] as ProviderId[]).map(pr => (
                      <button key={pr} onClick={() => s.setAssignment(p.id, pr)}
                        className={`px-1.5 py-1 ${s.assignments[p.id] === pr ? (pr === 'gemini' ? 'bg-sky-500/80 text-white' : 'bg-violet-500/80 text-white') : 'bg-transparent text-zinc-400 hover:bg-white/5'}`}>
                        {pr === 'gemini' ? 'Gemini' : 'Qwen'}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Roster editor */}
          <section>
            <button onClick={() => setShowRoster(v => !v)} className="flex items-center gap-1 text-xs font-semibold text-zinc-400 uppercase tracking-wider hover:text-zinc-200">
              {showRoster ? <ChevronDown size={14} /> : <ChevronRight size={14} />} {t('editPersonas')}
            </button>
            {showRoster && (
              <div className="mt-2 space-y-2">
                {s.roster.map(p => (
                  <div key={p.id} className="rounded-lg bg-zinc-800/60 border border-white/5 p-2.5 grid sm:grid-cols-[180px_1fr] gap-2">
                    <div className="space-y-1.5">
                      <input value={p.name} onChange={e => s.updatePersona(p.id, { name: e.target.value })} className="w-full rounded bg-zinc-900 border border-white/10 px-2 py-1 text-xs font-semibold" />
                      <div className="text-[10px]" style={{ color: SIDE_COLOR[p.side] }}>{sideLabel(p.side)} · {p.role}</div>
                      <select value={p.mastery} onChange={e => s.updatePersona(p.id, { mastery: e.target.value as Mastery })} className="w-full rounded bg-zinc-900 border border-white/10 px-1 py-1 text-xs">
                        {(Object.keys(MASTERY_LABEL) as Mastery[]).map(m => <option key={m} value={m}>{MASTERY_LABEL[m]}</option>)}
                      </select>
                      <label className="block text-[10px] text-zinc-400">Temper {Math.round(p.volatility * 100)}%
                        <input type="range" min={0} max={1} step={0.05} value={p.volatility} onChange={e => s.updatePersona(p.id, { volatility: +e.target.value })} className="w-full accent-violet-400" />
                      </label>
                    </div>
                    <textarea value={p.personality} onChange={e => s.updatePersona(p.id, { personality: e.target.value })} rows={4} className="w-full rounded bg-zinc-900 border border-white/10 px-2 py-1 text-xs" />
                  </div>
                ))}
                <button onClick={s.resetRoster} className="text-[11px] underline text-zinc-400 hover:text-zinc-200">Reset to default cast ({DEFAULT_ROSTER.length})</button>
              </div>
            )}
          </section>
        </div>

        <div className="p-5 border-t border-white/10 flex items-center justify-between gap-3 sticky bottom-0 bg-zinc-900">
          <span className="text-xs text-zinc-500">{sceneReady ? t('arenaReady') : t('loadingArena')}</span>
          <button disabled={!canStart} onClick={onStart}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold bg-violet-500 hover:bg-violet-400 disabled:opacity-40 disabled:cursor-not-allowed">
            <Play size={16} /> {t('start')}
          </button>
        </div>
      </div>
    </div>
  );
};

function Toggle({ label, icon, value, onChange, on, off }: { label: string; icon: React.ReactNode; value: boolean; onChange: (v: boolean) => void; on: string; off: string }) {
  return (
    <div>
      <label className="text-xs font-semibold text-zinc-400 uppercase tracking-wider flex items-center gap-1">{icon}{label}</label>
      <button onClick={() => onChange(!value)} className={`mt-2 w-full rounded-lg px-2 py-1.5 border text-sm font-semibold ${value ? 'bg-violet-500/30 border-violet-400/60 text-violet-100' : 'bg-zinc-800 border-white/10 text-zinc-400'}`}>
        {value ? on : off}
      </button>
    </div>
  );
}

function ModelPicker({ value, options, onChange }: { value: string; options: string[]; onChange: (v: string) => void }) {
  const opts = options.includes(value) ? options : [value, ...options];
  return (
    <select value={value} onChange={e => onChange(e.target.value)} className="w-full rounded bg-zinc-900 border border-white/10 px-2 py-1 text-xs">
      {opts.map(o => <option key={o} value={o}>{o}</option>)}
    </select>
  );
}
