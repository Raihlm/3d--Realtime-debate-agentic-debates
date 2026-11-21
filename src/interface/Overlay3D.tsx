import React from 'react';
import { useDebate } from '../store/debateStore';
import { useView } from '../store/viewStore';
import { AGENT_COUNT } from '../debate/roster';
import { EMO_COLOR, EMOJI, KIND_LABEL, useCast } from './ui';

/** Speech bubbles, thinking dots and emotion badges projected over the 3D characters. */
export const Overlay3D: React.FC = () => {
  const screen = useView(s => s.screen);
  const hovered = useView(s => s.hoveredId);
  const roster = useCast().filter(p => p.id < AGENT_COUNT);
  const moods = useDebate(s => s.moods);
  const bubble = useDebate(s => s.bubble);
  const thinkingId = useDebate(s => s.thinkingId);
  const selectedId = useDebate(s => s.selectedId);
  const status = useDebate(s => s.status);
  const active = status !== 'setup';

  return (
    <div className="absolute inset-0 z-[5] pointer-events-none overflow-hidden">
      {roster.map(p => {
        const pos = screen[p.id];
        if (!pos) return null;
        const mood = moods[p.id];
        const isSpeaker = bubble?.speakerId === p.id;
        const showName = hovered === p.id || selectedId === p.id || isSpeaker || !active;
        const emo = mood?.emotion ?? p.baselineEmotion;
        const ring = mood ? Math.round(mood.intensity * 100) : 0;
        return (
          <div key={p.id} className="absolute" style={{ left: pos.x, top: pos.y, transform: 'translate(-50%, -100%)' }}>
            <div className="flex flex-col items-center gap-1">
              {isSpeaker && bubble && (
                <div className={`mb-1 max-w-[300px] min-w-[120px] rounded-2xl px-3 py-2 text-[13px] leading-snug shadow-xl border bg-white text-zinc-900 relative
                  ${bubble.kind === 'interruption' || bubble.kind === 'comeback' ? 'border-red-500 ring-2 ring-red-400/60' : bubble.kind === 'warning' ? 'border-amber-400 ring-2 ring-amber-300/70' : 'border-zinc-200'}
                  ${emo === 'angry' ? 'animate-[shake_0.35s_ease-in-out_2]' : ''}`}>
                  <div className="text-[10px] font-bold uppercase tracking-wider mb-0.5" style={{ color: p.color }}>
                    {p.name} · {KIND_LABEL[bubble.kind]}
                  </div>
                  <span className={emo === 'angry' && (mood?.intensity ?? 0) > 0.7 ? 'font-semibold' : ''}>
                    {tail(bubble.text, 260)}
                  </span>
                  {!bubble.done && <span className="inline-block w-1.5 h-3.5 ml-0.5 bg-zinc-400 animate-pulse align-middle" />}
                  <div className="absolute left-1/2 -bottom-1.5 w-3 h-3 bg-white border-r border-b border-zinc-200 rotate-45 -translate-x-1/2" />
                </div>
              )}
              {thinkingId === p.id && !isSpeaker && (
                <div className="mb-1 rounded-full bg-white/90 px-2.5 py-1 flex gap-1 shadow">
                  {[0, 150, 300].map(d => <span key={d} className="w-1.5 h-1.5 rounded-full bg-zinc-500 animate-bounce" style={{ animationDelay: `${d}ms` }} />)}
                </div>
              )}
              {active && (
                <div className="relative w-7 h-7 rounded-full flex items-center justify-center text-base bg-zinc-900/70"
                  style={{ background: `conic-gradient(${EMO_COLOR[emo]} ${ring}%, rgba(24,24,27,0.75) ${ring}%)` }}>
                  <span className="w-6 h-6 rounded-full bg-zinc-900/90 flex items-center justify-center">{EMOJI[emo]}</span>
                </div>
              )}
              {showName && (
                <div className="px-2 py-0.5 rounded-full text-[10px] font-semibold text-white whitespace-nowrap" style={{ background: `${p.color}dd` }}>
                  {p.name}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};

function tail(s: string, n: number) {
  return s.length > n ? '…' + s.slice(s.length - n).replace(/^\S*\s/, '') : s;
}
