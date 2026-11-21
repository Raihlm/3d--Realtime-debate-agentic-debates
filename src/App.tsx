import { AlertTriangle, RotateCw } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { DebateSession } from './debate/DebateSession';
import { SessionConfig } from './debate/types';
import { HistoryPanel } from './interface/HistoryPanel';
import { useT } from './interface/i18n';
import { ModelLogPanel } from './interface/ModelLogPanel';
import { Overlay3D } from './interface/Overlay3D';
import { RosterPanel } from './interface/RosterPanel';
import { SetupModal } from './interface/SetupModal';
import { TopBar } from './interface/TopBar';
import { TranscriptPanel } from './interface/TranscriptPanel';
import { UserInputBar } from './interface/UserInputBar';
import { VerdictModal } from './interface/VerdictModal';
import { SceneManager } from './simulation/SceneManager';
import { useDebate } from './store/debateStore';
import { useSettings } from './store/settingsStore';
import { useView } from './store/viewStore';

const App: React.FC = () => {
  const t = useT();
  const canvasRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<SceneManager | null>(null);
  const sessionRef = useRef<DebateSession | null>(null);
  const status = useDebate(s => s.status);
  const errorMessage = useDebate(s => s.errorMessage);
  const webgpuError = useView(s => s.webgpuError);
  const [showLog, setShowLog] = useState(false);
  const [showSetup, setShowSetup] = useState(true);
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    if (!canvasRef.current) return;
    const sm = new SceneManager(canvasRef.current);
    sceneRef.current = sm;
    if (import.meta.env.DEV) (window as any).__scene = sm;
    return () => { sessionRef.current?.stop(); sm.dispose(); sceneRef.current = null; };
  }, []);

  const isActive = () => ['running', 'paused', 'error'].includes(useDebate.getState().status);

  /** Stop the current session (kept in history as unfinished) and clear the stage. */
  const endCurrent = () => {
    sessionRef.current?.stop();
    sessionRef.current = null;
    sceneRef.current?.director?.reset();
    useDebate.getState().reset();
  };

  /** Ask before discarding a live debate. */
  const confirmEnd = () => !isActive() || window.confirm(t('confirmNew'));

  const startWith = (config: SessionConfig) => {
    endCurrent();
    if (import.meta.env.DEV) (window as any).__session = null;
    const session = new DebateSession(sceneRef.current?.director ?? null, config);
    sessionRef.current = session;
    if (import.meta.env.DEV) (window as any).__session = session;
    setShowSetup(false);
    setShowHistory(false);
    session.start();
  };

  const start = () => startWith(useSettings.getState().toConfig());

  const onNew = () => {
    if (!confirmEnd()) return;
    if (isActive()) endCurrent();
    setShowSetup(true);
  };

  const onStop = () => {
    if (!confirmEnd()) return;
    endCurrent();
    setShowSetup(true);
  };

  const onRerun = (c: SessionConfig) => {
    if (!confirmEnd()) return;
    useSettings.getState().loadConfig(c);
    startWith(useSettings.getState().toConfig());
  };

  const onEdit = (c: SessionConfig) => {
    if (!confirmEnd()) return;
    if (isActive()) endCurrent();
    useSettings.getState().loadConfig(c);
    setShowHistory(false);
    setShowSetup(true);
  };

  const inDebate = status !== 'setup';

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#1c1f27] font-sans">
      <div ref={canvasRef} className="absolute inset-0" />
      <Overlay3D />

      {inDebate && (
        <>
          <TopBar
            onPause={() => sessionRef.current?.pause()}
            onResume={() => sessionRef.current?.resume()}
            onSkip={() => sessionRef.current?.skip()}
            onStop={onStop}
            onToggleLog={() => setShowLog(v => !v)}
            onNew={onNew}
            onHistory={() => setShowHistory(true)}
          />
          <RosterPanel />
          <TranscriptPanel />
          <UserInputBar onSend={(text, target, mode) => sessionRef.current?.userInterject(text, target, mode) ?? false} />
          {!showSetup && <VerdictModal onNew={onNew} />}
        </>
      )}

      {showLog && <ModelLogPanel onClose={() => setShowLog(false)} />}

      {status === 'error' && (
        <div className="absolute top-24 left-1/2 -translate-x-1/2 z-30 max-w-xl rounded-xl bg-red-950/90 border border-red-500/50 text-red-100 px-4 py-3 shadow-xl flex items-start gap-3">
          <AlertTriangle className="shrink-0 mt-0.5" size={18} />
          <div className="text-sm min-w-0">
            <div className="font-bold">All models failed for this turn</div>
            <div className="text-xs text-red-200/80 break-words mt-0.5">{errorMessage}</div>
            <div className="text-xs text-red-200/70 mt-1">Start Ollama (<code>ollama serve</code>) or add a Gemini key, then retry.</div>
          </div>
          <button onClick={() => sessionRef.current?.retry()} className="shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-500 hover:bg-red-400 text-white text-xs font-bold">
            <RotateCw size={12} /> Retry
          </button>
        </div>
      )}

      {showSetup && (
        <SetupModal
          onStart={start}
          onHistory={() => setShowHistory(true)}
          onCancel={inDebate ? () => setShowSetup(false) : undefined}
        />
      )}

      {showHistory && <HistoryPanel onClose={() => setShowHistory(false)} onRerun={onRerun} onEdit={onEdit} />}

      {webgpuError && (
        <div className="absolute bottom-3 left-3 z-50 max-w-sm text-xs rounded-lg bg-amber-900/90 text-amber-100 px-3 py-2">{webgpuError}</div>
      )}

      <div className="absolute bottom-1 right-3 z-0 text-[9px] text-zinc-500/70 pointer-events-none">
        3D assets © Arturo Paracuellos (unboring.net) · CC BY-NC 4.0 · based on The Delegation
      </div>
    </div>
  );
};

export default App;
