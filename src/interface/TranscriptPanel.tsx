import { Download, Shuffle } from 'lucide-react';
import React, { useEffect, useRef } from 'react';
import { Turn } from '../debate/types';
import { useDebate } from '../store/debateStore';
import { useT } from './i18n';
import { download, EMO_COLOR, EMOJI, exportTranscript, KIND_LABEL, SIDE_COLOR, useCast } from './ui';

const VERDICT_STYLE: Record<string, string> = {
  correct: 'bg-emerald-500/20 text-emerald-300',
  misleading: 'bg-amber-500/20 text-amber-300',
  false: 'bg-red-500/25 text-red-300',
  weak_logic: 'bg-orange-500/20 text-orange-300',
};

export const TranscriptPanel: React.FC = () => {
  const turns = useDebate(s => s.turns);
  const thinkingId = useDebate(s => s.thinkingId);
  const roster = useCast();
  const topic = useDebate(s => s.config?.topic ?? '');
  const t = useT();
  const endRef = useRef<HTMLDivElement>(null);
  const bubbleLen = useDebate(s => s.bubble?.text.length ?? 0);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [turns.length, bubbleLen > 0 && Math.floor(bubbleLen / 80)]);

  const thinker = roster.find(p => p.id === thinkingId);

  return (
    <div className="absolute right-3 top-24 bottom-3 z-10 w-[22rem] max-w-[45vw] flex flex-col rounded-2xl bg-zinc-900/80 backdrop-blur border border-white/10 pointer-events-auto">
      <div className="flex items-center justify-between px-3 py-2 border-b border-white/10">
        <span className="text-[11px] font-bold tracking-widest uppercase text-zinc-400">{t('transcript')}</span>
        <button title="Export transcript (.md)" disabled={!turns.length}
          onClick={() => download(`debate-${Date.now()}.md`, exportTranscript(topic, roster, turns))}
          className="p-1 rounded hover:bg-white/10 text-zinc-400 disabled:opacity-30"><Download size={14} /></button>
      </div>
      <div className="flex-1 overflow-y-auto px-3 py-2 space-y-2.5">
        {turns.length === 0 && <div className="text-xs text-zinc-500 py-6 text-center">The jury is about to open the debate…</div>}
        {turns.map((t, i) => <Entry key={t.id} t={t} isLast={i === turns.length - 1} />)}
        {thinker && (
          <div className="text-[11px] text-zinc-500 flex items-center gap-1.5">
            <span className="flex gap-0.5"><Dot d={0} /><Dot d={150} /><Dot d={300} /></span>
            {thinker.name} is preparing…
          </div>
        )}
        <div ref={endRef} />
      </div>
    </div>
  );
};

function Dot({ d }: { d: number }) {
  return <span className="w-1 h-1 rounded-full bg-zinc-400 animate-bounce" style={{ animationDelay: `${d}ms` }} />;
}

const Entry: React.FC<{ t: Turn; isLast: boolean }> = ({ t, isLast }) => {
  const roster = useCast();
  const tr = useT();
  const showThoughts = useDebate(s => s.showThoughts);
  const bubble = useDebate(s => (isLast ? s.bubble : null));
  const sp = roster.find(p => p.id === t.speakerId)!;
  const target = t.targetId !== null ? roster.find(p => p.id === t.targetId) : null;
  const text = isLast && bubble && bubble.speakerId === t.speakerId && !bubble.done ? bubble.text : t.text;

  const special =
    t.kind === 'user' ? 'border-l-2 border-violet-400 bg-violet-500/10'
      : t.kind === 'stop' ? 'border-l-4 border-red-500 bg-red-500/15'
      : t.kind === 'topic_warning' ? 'border-l-2 border-orange-400 bg-orange-500/10'
      : t.kind === 'interruption' || t.kind === 'comeback' ? 'border-l-2 border-red-400/80 bg-red-500/5'
      : t.kind === 'warning' ? 'border-l-2 border-amber-400 bg-amber-500/10'
        : t.kind === 'correction' || t.kind === 'critique' ? 'border-l-2 border-emerald-400/80 bg-emerald-500/5'
          : t.kind === 'ruling' || t.kind === 'verdict' ? 'border-l-2 border-yellow-300 bg-yellow-400/5'
            : 'border-l-2 border-transparent';

  return (
    <div className={`rounded-lg pl-2 pr-1 py-1 ${special}`}>
      <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
        <span className="w-2 h-2 rounded-full" style={{ background: sp.color }} />
        <span className="font-bold" style={{ color: SIDE_COLOR[sp.side] }}>{sp.name}</span>
        <span className="text-zinc-500">{KIND_LABEL[t.kind]}</span>
        {target && <span className="text-zinc-500">→ <span className="text-zinc-300">{target.name}</span></span>}
        {t.decision && (
          <span className={`px-1.5 rounded font-bold text-[10px] uppercase ${t.decision === 'refuse' ? 'bg-red-500/25 text-red-300' : 'bg-emerald-500/20 text-emerald-300'}`}>
            {t.decision === 'refuse' ? '✋ ' + tr('refused') : '✓ ' + tr('accepted')}
          </span>
        )}
        {t.cutShort && <span className="text-[10px] text-red-300">✂</span>}
        <span className="ml-auto px-1.5 rounded-full text-[10px]" style={{ background: `${EMO_COLOR[t.emotion]}22`, color: EMO_COLOR[t.emotion] }}>{EMOJI[t.emotion]} {t.emotion}</span>
      </div>
      {t.factCheck && (
        <div className="mt-1 text-[10px] flex items-center gap-1.5">
          <span className={`px-1.5 py-0.5 rounded font-bold uppercase ${VERDICT_STYLE[t.factCheck.verdict]}`}>{t.factCheck.verdict.replace('_', ' ')}</span>
          <span className="text-zinc-400 italic truncate" title={t.factCheck.claim}>“{t.factCheck.claim}”</span>
        </div>
      )}
      {t.offTopic && (
        <div className="mt-1 text-[10px] font-semibold text-orange-300">
          ⚠ {tr('strike')} {t.offTopic.strike}{t.offTopic.maxStrikes > 0 ? `/${t.offTopic.maxStrikes}` : ''} — {t.offTopic.reason}
        </div>
      )}
      {t.ruling && (
        <div className="mt-1 text-[10px] font-semibold">
          <span className="text-[#5b8cff]">Pro {t.ruling.pro}</span> · <span className="text-[#ff8a4c]">Con {t.ruling.con}</span>
          <span className="text-zinc-400"> — round to {t.ruling.winner === 'tie' ? 'nobody (tie)' : t.ruling.winner === 'pro' ? 'Team Pro' : 'Team Con'}</span>
        </div>
      )}
      <p className={`mt-1 text-[13px] leading-snug text-zinc-100 ${t.attackLevel >= 3 ? 'font-semibold' : ''}`}>{text}</p>
      {showThoughts && t.thought && <p className="mt-1 text-[11px] italic text-violet-300/90">💭 {t.thought}</p>}
      {t.model && (
        <div className="mt-0.5 text-[9px] text-zinc-600 flex items-center gap-1">
          {t.model.provider}/{t.model.model} · {(t.model.latencyMs / 1000).toFixed(1)}s
          {t.model.fallback && <span className="text-amber-500/80 flex items-center gap-0.5" title={t.model.hops.join(' → ')}><Shuffle size={9} />fallback</span>}
        </div>
      )}
    </div>
  );
};
