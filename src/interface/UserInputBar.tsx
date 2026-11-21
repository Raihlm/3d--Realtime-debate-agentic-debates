import { Hand, Loader2, MessageSquare, Send } from 'lucide-react';
import React, { useState } from 'react';
import { USER_ID } from '../debate/roster';
import { useDebate } from '../store/debateStore';
import { useT } from './i18n';
import { SIDE_COLOR, useCast } from './ui';

interface Props {
  onSend: (text: string, targetId: number | null, mode: 'interrupt' | 'comment') => boolean;
}

/** The human audience member: interrupt or comment, addressed to anyone on stage. */
export const UserInputBar: React.FC<Props> = ({ onSend }) => {
  const t = useT();
  const cast = useCast();
  const status = useDebate(s => s.status);
  const awaiting = useDebate(s => s.awaitingUser);
  const allowed = useDebate(s => s.config?.allowUserInterjections ?? true);
  const userBubble = useDebate(s => (s.bubble?.speakerId === USER_ID ? s.bubble : null));
  const lastUserMode = useDebate(s => [...s.turns].reverse().find(x => x.kind === 'user')?.userMode);
  const [text, setText] = useState('');
  const [target, setTarget] = useState<string>('current');
  const [mode, setMode] = useState<'interrupt' | 'comment'>('interrupt');

  if (status === 'setup' || status === 'finished') return null;
  if (!allowed) {
    return <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 text-[11px] text-zinc-500 bg-zinc-900/70 rounded-lg px-3 py-1.5">{t('interjectionsOff')}</div>;
  }

  const disabled = awaiting || (status !== 'running' && status !== 'paused');
  const submit = () => {
    if (!text.trim() || disabled) return;
    const ok = onSend(text, target === 'current' ? null : +target, mode);
    if (ok) setText('');
  };

  return (
    <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 w-[min(640px,calc(100vw-38rem))] min-w-[340px] pointer-events-auto">
      {userBubble && (
        <div className="mb-2 mx-auto w-fit max-w-full rounded-2xl bg-white text-zinc-900 px-3 py-2 text-[13px] shadow-xl border-2 border-violet-400">
          <div className="text-[10px] font-bold uppercase tracking-wider text-violet-600 mb-0.5">
            {cast.find(p => p.id === USER_ID)?.name} · {lastUserMode === 'interrupt' ? t('interrupt') : t('comment')}
          </div>
          {userBubble.text}
        </div>
      )}
      <div className="rounded-2xl bg-zinc-900/90 backdrop-blur border border-white/15 shadow-2xl p-2 flex items-center gap-2">
        <div className="flex rounded-lg overflow-hidden border border-white/10 text-[11px] font-semibold shrink-0">
          <button onClick={() => setMode('interrupt')} title={t('interrupt')}
            className={`px-2 py-1.5 flex items-center gap-1 ${mode === 'interrupt' ? 'bg-red-500/80 text-white' : 'text-zinc-400 hover:bg-white/5'}`}>
            <Hand size={12} /> {t('interrupt')}
          </button>
          <button onClick={() => setMode('comment')} title={t('comment')}
            className={`px-2 py-1.5 flex items-center gap-1 ${mode === 'comment' ? 'bg-sky-500/80 text-white' : 'text-zinc-400 hover:bg-white/5'}`}>
            <MessageSquare size={12} /> {t('comment')}
          </button>
        </div>
        <select value={target} onChange={e => setTarget(e.target.value)} title={t('addressTo')}
          className="shrink-0 max-w-[150px] bg-zinc-800 border border-white/10 rounded-lg text-xs px-1.5 py-1.5 text-zinc-200">
          <option value="current">→ {t('currentSpeaker')}</option>
          {cast.filter(p => p.id !== USER_ID).map(p => (
            <option key={p.id} value={p.id} style={{ color: SIDE_COLOR[p.side] }}>→ {p.name}</option>
          ))}
        </select>
        <input
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') submit(); }}
          placeholder={awaiting ? t('waitingFor') : t('typeHere')}
          disabled={disabled}
          maxLength={280}
          className="flex-1 min-w-0 bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none px-1 disabled:opacity-50"
        />
        <button onClick={submit} disabled={disabled || !text.trim()} title={t('send')}
          className="shrink-0 p-2 rounded-lg bg-violet-500 hover:bg-violet-400 text-white disabled:opacity-30">
          {awaiting ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
        </button>
      </div>
    </div>
  );
};
