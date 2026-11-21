import { Activity, Brain, History, Mic, MicOff, Pause, Play, Plus, SkipForward, Square, Video, VideoOff } from 'lucide-react';
import React from 'react';
import { useDebate } from '../store/debateStore';
import { useSettings } from '../store/settingsStore';
import { useT } from './i18n';
import { tensionColor, tensionLabel } from './ui';

interface Props {
  onPause: () => void;
  onResume: () => void;
  onSkip: () => void;
  onStop: () => void;
  onToggleLog: () => void;
  onNew: () => void;
  onHistory: () => void;
}

export const TopBar: React.FC<Props> = ({ onPause, onResume, onSkip, onStop, onToggleLog, onNew, onHistory }) => {
  const d = useDebate();
  const s = useSettings();
  const tr = useT();
  const topic = d.config?.title && d.config.title !== d.config.topic ? `${d.config.title} — ${d.config.topic}` : d.config?.topic ?? '';
  const t = d.tension;
  const k = Math.max(0, Math.min(1, t / 100));
  const proShare = 50 + d.momentum * 50;

  return (
    <div className="absolute top-0 inset-x-0 z-20 pointer-events-none">
      <div className="m-3 rounded-2xl bg-zinc-900/80 backdrop-blur border border-white/10 shadow-xl px-4 py-2.5 flex flex-wrap items-center gap-x-6 gap-y-2 pointer-events-auto text-zinc-100">
        <div className="min-w-0 flex-1 basis-64">
          <div className="text-[10px] font-semibold tracking-widest uppercase text-violet-300">
            {d.phase}{d.round > 0 ? ` · Round ${d.round}/${d.totalRounds}` : ''}{d.status === 'paused' ? ' · Paused' : ''}
          </div>
          <div className="text-sm font-bold truncate" title={topic}>“{topic}”</div>
          <div className="mt-1 flex items-center gap-2" title={tr('progress')}>
            <div className="w-40 h-1 rounded-full bg-zinc-700 overflow-hidden">
              <div className={`h-full transition-all duration-700 ${d.stopReason ? 'bg-red-400' : 'bg-violet-400'}`} style={{ width: `${d.status === 'finished' && !d.stopReason ? 100 : d.progress}%` }} />
            </div>
            <span className="text-[10px] text-zinc-400">{d.status === 'finished' && !d.stopReason ? 100 : d.progress}%</span>
          </div>
        </div>

        {/* Tension meter */}
        <div className="w-44">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-wider font-semibold">
            <span className="text-zinc-400">{tr('tension')}</span>
            <span style={{ color: tensionColor(t) }}>{tensionLabel(t)} {Math.round(t)}</span>
          </div>
          <div className="h-2 mt-1 rounded-full bg-zinc-700 overflow-hidden">
            <div className={`h-full rounded-full transition-all duration-700 ${t > 70 ? 'animate-pulse' : ''}`}
              style={{ width: `${Math.max(3, t)}%`, background: tensionColor(t), boxShadow: `0 0 ${6 + k * 14}px ${tensionColor(t)}` }} />
          </div>
        </div>

        {/* Momentum / scores */}
        <div className="w-56">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-wider font-semibold">
            <span className="text-[#5b8cff]">Pro {d.scores.pro}</span>
            <span className="text-zinc-400">{tr('momentum')}</span>
            <span className="text-[#ff8a4c]">{d.scores.con} Con</span>
          </div>
          <div className="h-2 mt-1 rounded-full overflow-hidden flex bg-zinc-700">
            <div className="h-full bg-[#5b8cff] transition-all duration-700" style={{ width: `${proShare}%` }} />
            <div className="h-full bg-[#ff8a4c] flex-1" />
          </div>
        </div>

        {/* Controls */}
        <div className="flex items-center gap-1">
          {d.status === 'paused'
            ? <IconBtn title="Resume" onClick={onResume}><Play size={16} /></IconBtn>
            : <IconBtn title="Pause" onClick={onPause} disabled={d.status !== 'running'}><Pause size={16} /></IconBtn>}
          <IconBtn title="Skip current speech" onClick={onSkip} disabled={d.status !== 'running'}><SkipForward size={16} /></IconBtn>
          <select title="Playback speed" value={d.speed} onChange={e => d.set({ speed: +e.target.value })}
            className="bg-zinc-800 border border-white/10 rounded-lg text-xs px-1.5 py-1.5">
            {[0.5, 0.75, 1, 1.5, 2].map(v => <option key={v} value={v}>{v}×</option>)}
          </select>
          <IconBtn title="Show inner thoughts" active={d.showThoughts} onClick={() => d.set({ showThoughts: !d.showThoughts })}><Brain size={16} /></IconBtn>
          <IconBtn title="Voice" active={s.tts} onClick={() => s.set({ tts: !s.tts })}>{s.tts ? <Mic size={16} /> : <MicOff size={16} />}</IconBtn>
          <IconBtn title="Director camera" active={s.directorCam} onClick={() => s.set({ directorCam: !s.directorCam })}>{s.directorCam ? <Video size={16} /> : <VideoOff size={16} />}</IconBtn>
          <IconBtn title="Model log & fallbacks" onClick={onToggleLog}><Activity size={16} /></IconBtn>
          <IconBtn title={tr('history')} onClick={onHistory}><History size={16} /></IconBtn>
          <IconBtn title="Stop" onClick={onStop} disabled={d.status === 'finished'}><Square size={14} /></IconBtn>
          <button onClick={onNew} className="ml-1 flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-violet-500 hover:bg-violet-400 text-xs font-bold text-white">
            <Plus size={14} /> {tr('newDebate')}
          </button>
        </div>
      </div>
    </div>
  );
};

function IconBtn({ children, onClick, title, active, disabled }: { children: React.ReactNode; onClick: () => void; title: string; active?: boolean; disabled?: boolean }) {
  return (
    <button title={title} onClick={onClick} disabled={disabled}
      className={`p-1.5 rounded-lg border transition-colors disabled:opacity-30 ${active ? 'bg-violet-500/30 border-violet-400/50 text-violet-100' : 'bg-white/5 border-white/10 hover:bg-white/10 text-zinc-300'}`}>
      {children}
    </button>
  );
}
