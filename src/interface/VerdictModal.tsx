import { Crown, Download, RotateCcw, X } from 'lucide-react';
import React, { useState } from 'react';
import { TeamScores } from '../debate/types';
import { useDebate } from '../store/debateStore';
import { useT } from './i18n';
import { download, exportTranscript, useCast } from './ui';

const CRITERIA: (keyof TeamScores)[] = ['argument', 'evidence', 'rebuttal', 'conduct'];

export const VerdictModal: React.FC<{ onNew: () => void }> = ({ onNew }) => {
  const verdict = useDebate(s => s.verdict);
  const status = useDebate(s => s.status);
  const turns = useDebate(s => s.turns);
  const warnings = useDebate(s => s.warnings);
  const roster = useCast();
  const topic = useDebate(s => s.config?.topic ?? '');
  const stopReason = useDebate(s => s.stopReason);
  const t = useT();
  const [closed, setClosed] = useState(false);

  if (!verdict || status !== 'finished' || closed) {
    return closed ? (
      <button onClick={() => setClosed(false)} className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-xl bg-yellow-400 text-zinc-900 font-bold shadow-xl pointer-events-auto flex items-center gap-2">
        <Crown size={16} /> Show verdict
      </button>
    ) : null;
  }

  const total = (s: TeamScores) => CRITERIA.reduce((a, k) => a + s[k], 0);
  const winColor = verdict.winner === 'pro' ? '#5b8cff' : '#ff8a4c';
  const corrections = turns.filter(x => (x.kind === 'correction' || x.kind === 'critique') && x.factCheck && x.factCheck.verdict !== 'correct').length;
  const interruptions = turns.filter(x => x.kind === 'interruption' || (x.kind === 'user' && x.userMode === 'interrupt')).length;
  const totalWarnings = Object.values(warnings).reduce((a, b) => a + b, 0);
  const peak = Math.max(0, ...turns.map(x => x.tension));

  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4 pointer-events-auto">
      <div className="w-full max-w-lg rounded-2xl bg-zinc-900 border border-white/10 shadow-2xl text-zinc-100 overflow-hidden">
        <div className="p-5 text-center relative" style={{ background: `linear-gradient(135deg, ${winColor}55, transparent)` }}>
          <button onClick={() => setClosed(true)} className="absolute right-3 top-3 p-1 rounded hover:bg-white/10"><X size={16} /></button>
          <Crown className="mx-auto text-yellow-300" size={28} />
          {stopReason && <div className="text-sm font-black text-red-300 mt-1">⛔ {t('stoppedTitle')}</div>}
          <div className="text-xs uppercase tracking-widest text-zinc-300 mt-1">{t('winner')}</div>
          <div className="text-3xl font-black" style={{ color: winColor }}>{verdict.winner === 'pro' ? 'Team Pro' : 'Team Con'}</div>
          {stopReason && <div className="text-xs text-red-200/80 mt-1">{t('forfeit')} — {stopReason}</div>}
          <div className="text-xs text-zinc-400 mt-1 truncate">“{topic}”</div>
        </div>

        <div className="p-5 space-y-4">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[11px] uppercase tracking-wider text-zinc-500">
                <th className="text-left font-semibold">Criterion</th>
                <th className="text-right font-semibold text-[#5b8cff]">Pro</th>
                <th className="text-right font-semibold text-[#ff8a4c]">Con</th>
              </tr>
            </thead>
            <tbody>
              {CRITERIA.map(k => (
                <tr key={k} className="border-t border-white/5">
                  <td className="py-1 capitalize text-zinc-300">{k}</td>
                  <td className={`text-right ${verdict.pro[k] > verdict.con[k] ? 'font-bold' : 'text-zinc-400'}`}>{verdict.pro[k]}</td>
                  <td className={`text-right ${verdict.con[k] > verdict.pro[k] ? 'font-bold' : 'text-zinc-400'}`}>{verdict.con[k]}</td>
                </tr>
              ))}
              <tr className="border-t border-white/20 font-black">
                <td className="py-1">Total</td>
                <td className="text-right text-[#5b8cff]">{total(verdict.pro)}</td>
                <td className="text-right text-[#ff8a4c]">{total(verdict.con)}</td>
              </tr>
            </tbody>
          </table>

          <div className="rounded-xl bg-white/5 p-3 text-sm space-y-1">
            <div><span className="text-zinc-400">MVP:</span> <span className="font-bold text-yellow-300">{verdict.mvp || '—'}</span></div>
            {verdict.bestMoment && <div className="text-zinc-300 text-xs">{verdict.bestMoment}</div>}
          </div>

          <div className="grid grid-cols-4 gap-2 text-center">
            {[['Peak tension', peak], ['Interruptions', interruptions], ['Fact-checks', corrections], ['Warnings', totalWarnings]].map(([l, v]) => (
              <div key={l as string} className="rounded-lg bg-white/5 py-2">
                <div className="text-lg font-black">{v}</div>
                <div className="text-[10px] text-zinc-400">{l}</div>
              </div>
            ))}
          </div>

          <div className="flex gap-2">
            <button onClick={() => download(`debate-${Date.now()}.md`, exportTranscript(topic, roster, turns))}
              className="flex-1 flex items-center justify-center gap-2 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-sm font-semibold"><Download size={14} /> Transcript</button>
            <button onClick={onNew} className="flex-1 flex items-center justify-center gap-2 py-2 rounded-xl bg-violet-500 hover:bg-violet-400 text-sm font-bold"><RotateCcw size={14} /> New debate</button>
          </div>
        </div>
      </div>
    </div>
  );
};
