import { X } from 'lucide-react';
import React from 'react';
import { ProviderId } from '../debate/types';
import { useDebate } from '../store/debateStore';
import { useSettings } from '../store/settingsStore';

export const ModelLogPanel: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const log = useDebate(s => s.modelLog);
  const health = useDebate(s => s.health);
  const roster = useSettings(s => s.roster);
  const name = (id: number) => (id < 0 ? 'router' : roster.find(p => p.id === id)?.name ?? '?');

  return (
    <div className="absolute left-1/2 -translate-x-1/2 bottom-3 z-30 w-[min(760px,calc(100vw-2rem))] max-h-[40vh] flex flex-col rounded-2xl bg-zinc-900/95 border border-white/10 shadow-2xl text-zinc-200 pointer-events-auto">
      <div className="flex items-center gap-4 px-3 py-2 border-b border-white/10">
        <span className="text-[11px] font-bold tracking-widest uppercase text-zinc-400">Model log</span>
        {(['ollama', 'gemini'] as ProviderId[]).map(p => (
          <span key={p} className="text-[11px] flex items-center gap-1.5">
            <span className={`w-2 h-2 rounded-full ${health[p].status === 'ok' ? 'bg-emerald-400' : health[p].status === 'cooldown' ? 'bg-amber-400' : health[p].status === 'unknown' ? 'bg-zinc-500' : 'bg-red-500'}`} />
            {p === 'ollama' ? 'Local' : 'Gemini'}: <span className="text-zinc-400 truncate max-w-[220px]">{health[p].detail}</span>
          </span>
        ))}
        <button onClick={onClose} className="ml-auto p-1 rounded hover:bg-white/10"><X size={14} /></button>
      </div>
      <div className="overflow-y-auto font-mono text-[11px] px-3 py-1.5 space-y-0.5">
        {log.length === 0 && <div className="text-zinc-500 py-3">No calls yet.</div>}
        {[...log].reverse().map(e => (
          <div key={e.id} className="flex gap-2">
            <span className="text-zinc-600 shrink-0">{new Date(e.ts).toLocaleTimeString()}</span>
            <span className={`shrink-0 ${e.ok ? 'text-emerald-400' : 'text-red-400'}`}>{e.ok ? '✓' : '✗'}</span>
            <span className="shrink-0 w-28 truncate">{name(e.agentId)}</span>
            <span className={`shrink-0 ${e.provider === 'gemini' ? 'text-sky-300' : 'text-violet-300'}`}>{e.model}</span>
            <span className="shrink-0 text-zinc-500">{e.latencyMs ? `${(e.latencyMs / 1000).toFixed(1)}s` : ''}</span>
            <span className="text-zinc-400 truncate" title={e.note}>{e.note}</span>
          </div>
        ))}
      </div>
    </div>
  );
};
