import { AlertTriangle, Shuffle } from 'lucide-react';
import React from 'react';
import { sideLabel } from '../debate/roster';
import { Persona } from '../debate/types';
import { useDebate } from '../store/debateStore';
import { useSettings } from '../store/settingsStore';
import { AGENT_COUNT } from '../debate/roster';
import { EMO_COLOR, EMOJI, MASTERY_LABEL, SIDE_COLOR, useCast } from './ui';

const GROUPS: { title: string; side: Persona['side'] }[] = [
  { title: 'Jury', side: 'jury' },
  { title: 'Team Pro', side: 'pro' },
  { title: 'Team Con', side: 'con' },
  { title: 'Audience', side: 'audience' },
];

export const RosterPanel: React.FC = () => {
  const roster = useCast().filter(p => p.id < AGENT_COUNT);
  return (
    <div className="absolute left-3 top-24 bottom-3 z-10 w-64 overflow-y-auto space-y-3 pr-1 pointer-events-auto scrollbar-thin">
      {GROUPS.map(g => (
        <div key={g.side}>
          <div className="text-[10px] font-bold tracking-widest uppercase mb-1 px-1" style={{ color: SIDE_COLOR[g.side] }}>{g.title}</div>
          <div className="space-y-1.5">
            {roster.filter(p => p.side === g.side).map(p => <AgentCard key={p.id} p={p} />)}
          </div>
        </div>
      ))}
    </div>
  );
};

const AgentCard: React.FC<{ p: Persona }> = ({ p }) => {
  const mood = useDebate(s => s.moods[p.id]);
  const speaking = useDebate(s => s.currentSpeakerId === p.id);
  const thinking = useDebate(s => s.thinkingId === p.id);
  const selected = useDebate(s => s.selectedId === p.id);
  const usage = useDebate(s => s.agentModel[p.id]);
  const warnings = useDebate(s => s.warnings[p.id] ?? 0);
  const assigned = useDebate(s => s.config?.assignments[p.id]) ?? useSettings.getState().assignments[p.id];
  const lastThought = useDebate(s => [...s.turns].reverse().find(t => t.speakerId === p.id)?.thought);
  const showThoughts = useDebate(s => s.showThoughts);

  const stress = mood?.stress ?? 0;
  const emo = mood?.emotion ?? p.baselineEmotion;

  return (
    <button
      onClick={() => useDebate.setState({ selectedId: selected ? null : p.id })}
      className={`w-full text-left rounded-xl border px-2.5 py-2 backdrop-blur transition-all ${speaking ? 'bg-zinc-800/95 border-violet-400/70 shadow-[0_0_18px_rgba(139,92,246,0.35)]' : selected ? 'bg-zinc-800/90 border-white/30' : 'bg-zinc-900/75 border-white/10 hover:border-white/20'}`}
    >
      <div className="flex items-center gap-2">
        <div className="relative w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-lg" style={{ background: `${p.color}33`, boxShadow: `inset 0 0 0 2px ${p.color}` }}>
          <span className={emo === 'angry' ? 'animate-bounce' : ''}>{EMOJI[emo]}</span>
          {thinking && <span className="absolute -right-1 -top-1 w-3 h-3 rounded-full bg-violet-400 animate-ping" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-bold text-zinc-100 truncate flex items-center gap-1">
            {p.name}
            {warnings > 0 && <span title={`${warnings} warning(s)`} className="text-amber-400 flex items-center"><AlertTriangle size={11} />{warnings}</span>}
          </div>
          <div className="text-[10px] text-zinc-400 truncate">{p.role} · {MASTERY_LABEL[p.mastery]}</div>
        </div>
      </div>

      <div className="mt-1.5 flex items-center gap-1.5">
        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full" style={{ background: `${EMO_COLOR[emo]}22`, color: EMO_COLOR[emo] }}>
          {emo}
        </span>
        <div className="flex-1 h-1 rounded-full bg-zinc-700 overflow-hidden" title={`Intensity ${Math.round((mood?.intensity ?? 0) * 100)}%`}>
          <div className="h-full transition-all duration-700" style={{ width: `${(mood?.intensity ?? 0) * 100}%`, background: EMO_COLOR[emo] }} />
        </div>
      </div>
      <div className="mt-1 flex items-center gap-1.5 text-[9px] text-zinc-500">
        <span className="w-8">stress</span>
        <div className="flex-1 h-1 rounded-full bg-zinc-700 overflow-hidden">
          <div className="h-full transition-all duration-700" style={{ width: `${stress * 100}%`, background: stress > 0.7 ? '#ef4444' : stress > 0.45 ? '#f59e0b' : '#22c55e' }} />
        </div>
      </div>

      <div className="mt-1 flex items-center gap-1 text-[9px] text-zinc-500 truncate">
        {usage ? (
          <>
            <span className={usage.provider === 'gemini' ? 'text-sky-300' : 'text-violet-300'}>{usage.model}</span>
            {usage.fallback && <span title={usage.hops.join(' → ')} className="flex items-center gap-0.5 text-amber-400"><Shuffle size={9} /> fallback</span>}
          </>
        ) : (
          <span>assigned: {assigned === 'gemini' ? 'Gemini' : 'Qwen (local)'}</span>
        )}
      </div>

      {selected && (
        <div className="mt-2 pt-2 border-t border-white/10 text-[10px] text-zinc-300 space-y-1">
          <div style={{ color: SIDE_COLOR[p.side] }}>{sideLabel(p.side)}</div>
          <div className="text-zinc-400">{p.personality}</div>
          {showThoughts && lastThought && <div className="italic text-violet-200">💭 {lastThought}</div>}
        </div>
      )}
    </button>
  );
};
