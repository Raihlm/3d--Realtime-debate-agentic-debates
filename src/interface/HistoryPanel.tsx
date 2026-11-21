import { ArrowLeft, ChevronDown, ChevronRight, Copy, Crown, Download, History, Loader2, Play, RefreshCw, Trash2, X } from 'lucide-react';
import React, { useState } from 'react';
import { generateRecap } from '../debate/recap';
import { userPersona } from '../debate/roster';
import { SessionConfig, SessionRecord, SessionStatus } from '../debate/types';
import { useDebate } from '../store/debateStore';
import { useSessions } from '../store/sessionsStore';
import { useSettings } from '../store/settingsStore';
import { I18nKey, LangToggle, useT } from './i18n';
import { download, EMOJI, exportTranscript, KIND_LABEL, SIDE_COLOR } from './ui';

const STATUS_STYLE: Record<SessionStatus, string> = {
  in_progress: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  finished: 'bg-violet-500/20 text-violet-200 border-violet-500/40',
  stopped: 'bg-red-500/20 text-red-300 border-red-500/40',
  abandoned: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
};

export function StatusBadge({ status }: { status: SessionStatus }) {
  const t = useT();
  return (
    <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${STATUS_STYLE[status]}`}>
      {status === 'in_progress' && <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse mr-1 align-middle" />}
      {t(`status_${status}` as I18nKey)}
    </span>
  );
}

interface Props {
  onClose: () => void;
  onRerun: (c: SessionConfig) => void;
  onEdit: (c: SessionConfig) => void;
}

export const HistoryPanel: React.FC<Props> = ({ onClose, onRerun, onEdit }) => {
  const t = useT();
  const sessions = useSessions(s => s.sessions);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = sessions.find(s => s.id === openId) ?? null;

  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 pointer-events-auto">
      <div className="w-full max-w-4xl h-[88vh] flex flex-col rounded-2xl bg-zinc-900 border border-white/10 shadow-2xl text-zinc-100 overflow-hidden">
        <div className="flex items-center gap-3 px-5 py-3 border-b border-white/10">
          {open ? (
            <button onClick={() => setOpenId(null)} className="p-1 rounded hover:bg-white/10"><ArrowLeft size={16} /></button>
          ) : <History size={18} className="text-violet-300" />}
          <h2 className="font-black text-lg">{open ? (open.config.title || open.config.topic) : t('sessions')}</h2>
          <div className="ml-auto flex items-center gap-2">
            <LangToggle />
            <button onClick={onClose} className="p-1 rounded hover:bg-white/10"><X size={16} /></button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto">
          {open
            ? <SessionDetail rec={open} onRerun={onRerun} onEdit={onEdit} onDeleted={() => setOpenId(null)} />
            : <SessionList sessions={sessions} onOpen={setOpenId} />}
        </div>
      </div>
    </div>
  );
};

function SessionList({ sessions, onOpen }: { sessions: SessionRecord[]; onOpen: (id: string) => void }) {
  const t = useT();
  const lang = useSettings(s => s.uiLang);
  if (!sessions.length) return <div className="p-10 text-center text-sm text-zinc-500">{t('noSessions')}</div>;
  return (
    <div className="p-3 space-y-2">
      {sessions.map(r => (
        <button key={r.id} onClick={() => onOpen(r.id)}
          className="w-full text-left rounded-xl bg-zinc-800/60 hover:bg-zinc-800 border border-white/5 hover:border-white/15 px-4 py-3 transition-colors">
          <div className="flex items-center gap-2">
            <StatusBadge status={r.status} />
            <span className="text-[11px] text-zinc-500">{new Date(r.createdAt).toLocaleString(lang === 'id' ? 'id-ID' : 'en-US')}</span>
            {r.verdict && (
              <span className="ml-auto text-[11px] font-bold flex items-center gap-1" style={{ color: r.verdict.winner === 'pro' ? '#5b8cff' : '#ff8a4c' }}>
                <Crown size={12} /> {r.verdict.winner === 'pro' ? 'Team Pro' : 'Team Con'}
              </span>
            )}
          </div>
          <div className="mt-1 font-bold text-sm truncate">{r.config.title || r.config.topic}</div>
          {r.config.title && r.config.title !== r.config.topic && <div className="text-xs text-zinc-400 truncate">“{r.config.topic}”</div>}
          <div className="mt-2 flex items-center gap-3">
            <div className="flex-1 h-1.5 rounded-full bg-zinc-700 overflow-hidden">
              <div className={`h-full rounded-full ${r.status === 'stopped' ? 'bg-red-400' : r.status === 'finished' ? 'bg-violet-400' : r.status === 'abandoned' ? 'bg-amber-400' : 'bg-emerald-400'}`} style={{ width: `${r.status === 'finished' ? 100 : r.progress.percent}%` }} />
            </div>
            <span className="text-[11px] text-zinc-400 shrink-0 w-48 text-right truncate">
              {r.status === 'finished' ? 100 : r.progress.percent}% · {r.progress.phase}{r.progress.round ? ` R${r.progress.round}` : ''} · {r.turns.length} {t('turns')}
            </span>
          </div>
          <div className="mt-1.5 text-[11px] text-zinc-500">
            {r.config.rounds} {t('rounds')} · {r.config.language} · {t(`offTopic_${r.config.offTopicPolicy}` as I18nKey).split(' — ')[0]}
            {r.recap ? ' · ✓ ' + t('recap') : ''}
          </div>
        </button>
      ))}
    </div>
  );
}

function SessionDetail({ rec, onRerun, onEdit, onDeleted }: { rec: SessionRecord; onRerun: (c: SessionConfig) => void; onEdit: (c: SessionConfig) => void; onDeleted: () => void }) {
  const t = useT();
  const uiLang = useSettings(s => s.uiLang);
  const [recapLang, setRecapLang] = useState<'en' | 'id'>(uiLang);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [showTranscript, setShowTranscript] = useState(false);
  const isLive = useDebate(s => s.sessionId === rec.id && s.status !== 'finished' && s.status !== 'setup');
  const cast = [...rec.config.roster, userPersona(rec.config.userName)];
  const name = (id: number | null) => (id === null ? '' : cast.find(p => p.id === id)?.name ?? '?');
  const c = rec.config;
  const nGemini = Object.values(c.assignments).filter(p => p === 'gemini').length;

  const doRecap = async () => {
    setBusy(true); setErr(null);
    try { await generateRecap(rec); } catch (e: any) { setErr(e?.message ?? String(e)); }
    setBusy(false);
  };

  const percent = rec.status === 'finished' ? 100 : rec.progress.percent;
  const recapText = rec.recap ? (recapLang === 'en' ? rec.recap.en : rec.recap.id) : '';
  const points = rec.recap ? (recapLang === 'en' ? rec.recap.pointsEn : rec.recap.pointsId) : [];

  return (
    <div className="p-5 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge status={rec.status} />
        <span className="text-xs text-zinc-500">{new Date(rec.createdAt).toLocaleString(uiLang === 'id' ? 'id-ID' : 'en-US')}</span>
        <div className="ml-auto flex flex-wrap gap-2">
          <button disabled={isLive} onClick={() => onRerun(c)} className="text-xs flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-500 hover:bg-violet-400 font-bold disabled:opacity-40"><Play size={12} />{t('rerun')}</button>
          <button disabled={isLive} onClick={() => onEdit(c)} className="text-xs flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 disabled:opacity-40"><Copy size={12} />{t('duplicate')}</button>
          <button onClick={() => download(`debate-${rec.id}.md`, exportTranscript(c.topic, cast, rec.turns) + (rec.recap ? `\n\n## Recap (EN)\n\n${rec.recap.en}\n\n## Rangkuman (ID)\n\n${rec.recap.id}\n` : ''))}
            className="text-xs flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15"><Download size={12} />{t('export')}</button>
          <button disabled={isLive} onClick={() => { useSessions.getState().remove(rec.id); onDeleted(); }}
            className="text-xs flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/30 text-red-300 disabled:opacity-40"><Trash2 size={12} />{t('delete')}</button>
        </div>
      </div>

      <div className="text-base font-bold">“{c.topic}”</div>

      {/* Progress */}
      <div>
        <div className="flex justify-between text-[11px] text-zinc-400 mb-1">
          <span>{t('progress')}: {rec.progress.phase}{rec.progress.round ? ` · Round ${rec.progress.round}/${c.rounds}` : ''}</span>
          <span>{percent}% · {rec.turns.length} {t('turns')}</span>
        </div>
        <div className="h-2 rounded-full bg-zinc-700 overflow-hidden">
          <div className={`h-full ${rec.status === 'stopped' ? 'bg-red-400' : 'bg-violet-400'}`} style={{ width: `${percent}%` }} />
        </div>
        {rec.stopReason && <div className="mt-2 text-xs text-red-300">⛔ {t('stopReason')}: {rec.stopReason}</div>}
      </div>

      {/* Outcome + stats */}
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="rounded-xl bg-white/5 p-3 text-sm space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">{t('winner')}</div>
          {rec.verdict ? (
            <>
              <div className="font-black text-lg" style={{ color: rec.verdict.winner === 'pro' ? '#5b8cff' : '#ff8a4c' }}>
                {rec.verdict.winner === 'pro' ? 'Team Pro' : 'Team Con'}{rec.status === 'stopped' ? ` · ${t('forfeit')}` : ''}
              </div>
              {rec.verdict.mvp && <div className="text-xs text-zinc-300">MVP: <b className="text-yellow-300">{rec.verdict.mvp}</b></div>}
            </>
          ) : <div className="text-zinc-500 text-sm">—</div>}
          <div className="text-xs text-zinc-400">Rounds: Pro {rec.scores.pro} · Con {rec.scores.con}</div>
        </div>
        <div className="rounded-xl bg-white/5 p-3 grid grid-cols-4 gap-2 text-center">
          {([
            ['Peak', rec.stats.peakTension], ['Interrupt', rec.stats.interruptions], ['Fact-check', rec.stats.factChecks], ['Warnings', rec.stats.warnings],
            ['You', rec.stats.userInterjections], ['Refused', rec.stats.refusals], ['Off-topic', rec.stats.topicStrikes],
          ] as [string, number][]).map(([l, v]) => (
            <div key={l}><div className="font-black">{v}</div><div className="text-[9px] text-zinc-500">{l}</div></div>
          ))}
        </div>
      </div>

      {/* Recap */}
      <div className="rounded-xl border border-white/10 p-4">
        <div className="flex items-center gap-2 mb-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">{t('recap')}</span>
          <div className="flex rounded-md overflow-hidden border border-white/10 text-[10px] font-bold">
            {(['en', 'id'] as const).map(l => (
              <button key={l} onClick={() => setRecapLang(l)} className={`px-2 py-0.5 ${recapLang === l ? 'bg-violet-500 text-white' : 'text-zinc-400 hover:bg-white/5'}`}>
                {l === 'en' ? 'English' : 'Indonesia'}
              </button>
            ))}
          </div>
          {rec.recap && <span className="text-[10px] text-zinc-600">{rec.recap.model}{rec.recap.status !== rec.status ? ' · outdated' : ''}</span>}
          <button onClick={doRecap} disabled={busy} className="ml-auto text-xs flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 disabled:opacity-50">
            {busy ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
            {busy ? t('generating') : rec.recap ? t('regenerateRecap') : t('generateRecap')}
          </button>
        </div>
        {err && <div className="text-xs text-red-300 mb-2">{err}</div>}
        {rec.recap ? (
          <>
            <p className="text-sm text-zinc-200 leading-relaxed whitespace-pre-line">{recapText}</p>
            {points.length > 0 && (
              <>
                <div className="mt-3 text-[11px] font-bold uppercase tracking-wider text-zinc-500">{t('keyPoints')}</div>
                <ul className="mt-1 list-disc ml-5 text-sm text-zinc-300 space-y-0.5">{points.map((p, i) => <li key={i}>{p}</li>)}</ul>
              </>
            )}
          </>
        ) : <div className="text-sm text-zinc-500">{busy ? t('generating') : t('noRecap')}</div>}
      </div>

      {/* Config */}
      <div className="rounded-xl border border-white/10 p-4">
        <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-2">{t('config')}</div>
        <div className="grid sm:grid-cols-3 gap-x-4 gap-y-1.5 text-xs">
          <Cfg k={t('clashRounds')} v={c.rounds} />
          <Cfg k={t('language')} v={c.language} />
          <Cfg k={t('offTopic')} v={t(`offTopic_${c.offTopicPolicy}` as I18nKey)} />
          <Cfg k={t('allowUser')} v={c.allowUserInterjections ? `${t('on')} (${c.userName})` : t('off')} />
          <Cfg k="Gemini" v={`${c.geminiModel} · ${nGemini} agent(s)`} />
          <Cfg k="Local" v={`${c.ollamaModel} · ${9 - nGemini} agent(s)`} />
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {c.roster.map(p => (
            <span key={p.id} className="text-[10px] px-2 py-0.5 rounded-full bg-white/5 border border-white/10" title={p.personality}>
              <span style={{ color: SIDE_COLOR[p.side] }}>●</span> {p.name} · {p.mastery} · {c.assignments[p.id] === 'gemini' ? 'Gemini' : 'Qwen'}
            </span>
          ))}
        </div>
      </div>

      {/* Transcript */}
      <div className="rounded-xl border border-white/10">
        <button onClick={() => setShowTranscript(v => !v)} className="w-full flex items-center gap-1 px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-zinc-400 hover:text-zinc-200">
          {showTranscript ? <ChevronDown size={14} /> : <ChevronRight size={14} />} {t('transcript')} ({rec.turns.length})
        </button>
        {showTranscript && (
          <div className="px-4 pb-4 space-y-2 max-h-[50vh] overflow-y-auto">
            {rec.turns.map(x => (
              <div key={x.id} className="text-xs">
                <span className="font-bold" style={{ color: SIDE_COLOR[cast.find(p => p.id === x.speakerId)?.side ?? 'audience'] }}>{name(x.speakerId)}</span>
                <span className="text-zinc-500"> · {KIND_LABEL[x.kind]}{x.targetId !== null ? ` → ${name(x.targetId)}` : ''} · {EMOJI[x.emotion]}</span>
                {x.decision && <span className={`ml-1 font-bold ${x.decision === 'refuse' ? 'text-red-300' : 'text-emerald-300'}`}>[{x.decision === 'refuse' ? t('refused') : t('accepted')}]</span>}
                <div className="text-zinc-300">{x.text}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Cfg({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="flex gap-2 min-w-0"><span className="text-zinc-500 shrink-0">{k}:</span><span className="text-zinc-200 truncate">{v}</span></div>;
}
