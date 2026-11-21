import { useDebate } from '../store/debateStore';
import { computeStats, useSessions } from '../store/sessionsStore';
import { useSettings } from '../store/settingsStore';
import { DebateEngine } from './DebateEngine';
import { generateRecap } from './recap';
import { AGENT_COUNT, USER_ID } from './roster';
import { pauseSpeaking, speak, stopSpeaking } from './tts';
import { AgentMood, SessionConfig, SessionStatus, Turn } from './types';

/** Implemented by the 3D layer (simulation/StageDirector). */
export interface IStageDirector {
  applyMoods(moods: Record<number, AgentMood>): void;
  beginTurn(t: Turn): Promise<void>;
  endTurn(t: Turn, next: Turn | undefined): Promise<void>;
  setThinking(id: number | null): void;
  /** The human user addressed this agent. */
  reactToUser(targetId: number | null): void;
  finale(winner: 'pro' | 'con'): void;
  reset(): void;
}

const WORDS_PER_SEC = 2.8;

/**
 * DebateSession — owns one debate session: runs the engine (producer), plays turns
 * (consumer) and records everything into the persisted session history.
 */
export class DebateSession {
  private engine: DebateEngine;
  private stopped = false;
  private ended = false;
  private skipFlag = false;
  private unsub: () => void;
  public readonly sessionId: string;

  constructor(private readonly director: IStageDirector | null, private readonly config: SessionConfig) {
    this.engine = new DebateEngine(config);
    this.sessionId = useSessions.getState().create(config);
    const moods = this.engine.initialMoods();
    useDebate.getState().reset();
    useDebate.setState({
      status: 'running', moods, totalRounds: config.rounds, phase: 'Opening',
      sessionId: this.sessionId, config, cast: this.engine.cast(),
    });
    director?.reset();
    director?.applyMoods(moods);
    this.unsub = useDebate.subscribe((st, prev) => {
      if (st.thinkingId !== prev.thinkingId) this.director?.setThinking(st.thinkingId);
      if (st.status !== prev.status && (st.status === 'paused' || prev.status === 'paused')) pauseSpeaking(st.status === 'paused');
    });
  }

  public start() {
    void this.engine.run();
    void this.playLoop();
  }

  public pause() { if (useDebate.getState().status === 'running') useDebate.setState({ status: 'paused' }); }
  public resume() { if (useDebate.getState().status === 'paused') useDebate.setState({ status: 'running' }); }
  public skip() { this.skipFlag = true; stopSpeaking(); }
  public retry() { this.engine.retry(); }

  /** v2: the human audience member interrupts or comments. */
  public userInterject(text: string, targetId: number | null, mode: 'interrupt' | 'comment'): boolean {
    if (!this.config.allowUserInterjections) return false;
    const st = useDebate.getState();
    if (st.status !== 'running' && st.status !== 'paused') return false;
    const current = st.currentSpeakerId !== USER_ID ? st.currentSpeakerId : null;
    const t = this.engine.userInterject(text, targetId, mode, current);
    if (!t) return false;
    if (st.status === 'paused') this.resume();
    return true;
  }

  /** Stop playback. A session that hasn't reached its end is kept in history as "unfinished". */
  public stop() {
    this.stopped = true;
    this.engine.stop();
    stopSpeaking();
    this.unsub();
    if (!this.ended) this.persist('abandoned');
  }

  // ── Persistence ──────────────────────────────────────────────

  private persisted = false;

  private persist(status: SessionStatus) {
    // Once the session has been finalised (stopped / ended), never overwrite it again.
    if (this.persisted) return;
    if (status !== 'in_progress') this.persisted = true;
    const d = useDebate.getState();
    if (d.sessionId !== this.sessionId) return; // store already belongs to another session
    useSessions.getState().update(this.sessionId, {
      status,
      progress: { phase: d.phase, round: d.round, percent: d.progress },
      scores: d.scores,
      verdict: d.verdict,
      stopReason: d.stopReason ?? undefined,
      turns: d.turns,
      stats: computeStats(d.turns),
    });
  }

  // ── Playback ─────────────────────────────────────────────────

  private async playLoop() {
    while (!this.stopped) {
      const t = await this.engine.next();
      if (!t || this.stopped) break;
      await this.waitWhilePaused();
      await this.play(t);
      if (this.stopped) break;
      this.persist('in_progress');
    }
    if (this.stopped) return;

    this.ended = true;
    const byJury = this.engine.stoppedByJury;
    useDebate.setState({ status: 'finished', bubble: null, currentSpeakerId: null, currentTargetId: null, thinkingId: null });
    this.persist(byJury ? 'stopped' : 'finished');
    this.unsub();
    // Bilingual recap in the background.
    const rec = useSessions.getState().get(this.sessionId);
    if (rec) generateRecap(rec).catch(e => console.warn('[DebateSession] recap failed', e));
  }

  private async waitWhilePaused() {
    while (!this.stopped && (useDebate.getState().status === 'paused' || useDebate.getState().status === 'error')) {
      await delay(120);
    }
  }

  private async play(t: Turn) {
    const st = useDebate.getState();
    const settings = useSettings.getState();
    const persona = st.cast.find(p => p.id === t.speakerId)!;
    const isUser = t.speakerId === USER_ID;
    const in3D = t.speakerId < AGENT_COUNT;

    const patch: any = {
      phase: t.phase,
      round: t.round,
      currentSpeakerId: t.speakerId,
      currentTargetId: t.targetId,
      moods: t.moodSnapshot,
      tension: t.tension,
      momentum: t.momentum,
      progress: t.progress ?? st.progress,
      bubble: { speakerId: t.speakerId, text: '', full: t.text, kind: t.kind, done: false },
    };
    if (t.ruling) patch.scores = { pro: st.scores.pro + t.ruling.pro, con: st.scores.con + t.ruling.con };
    if ((t.kind === 'warning' || t.kind === 'topic_warning') && t.targetId !== null) {
      patch.warnings = { ...st.warnings, [t.targetId]: (st.warnings[t.targetId] ?? 0) + 1 };
    }
    if (t.kind === 'stop' && t.offTopic) patch.stopReason = t.offTopic.reason;
    useDebate.setState(patch);
    st.pushTurn(t);
    this.director?.applyMoods(t.moodSnapshot);

    if (in3D) await Promise.race([this.director?.beginTurn(t) ?? Promise.resolve(), delay(5000)]);
    else this.director?.reactToUser(t.targetId);

    // Reveal text (and optionally speak it). The user's own line is shown quickly.
    this.skipFlag = false;
    const speed = () => useDebate.getState().speed;
    const words = t.text.split(/\s+/).length;
    const ttsPromise = settings.tts && !isUser ? speak(t.text, persona, t.emotion, this.config.language, speed()) : null;
    let ttsDone = !ttsPromise;
    ttsPromise?.then(() => { ttsDone = true; });

    const total = isUser ? Math.max(900, words * 120) : Math.max(1400, (words / WORDS_PER_SEC) * 1000);
    let elapsed = 0;
    let cut = false;
    let last = performance.now();
    while (!this.stopped) {
      const now = performance.now();
      const dt = now - last; last = now;
      if (useDebate.getState().status === 'running') elapsed += dt * speed();
      const progress = Math.min(1, elapsed / total);

      // Interruptions cut the current speech short: opponents at ~60%, the human user immediately.
      const next = this.engine.peek();
      if (!cut && next && !isUser) {
        const opp = next.kind === 'interruption' && next.targetId === t.speakerId && progress > 0.6;
        const user = next.kind === 'user' && next.userMode === 'interrupt' && progress > 0.08;
        if (opp || user) { cut = true; stopSpeaking(); }
      }
      if (this.skipFlag || cut) break;

      const shown = t.text.slice(0, Math.ceil(t.text.length * progress));
      const b = useDebate.getState().bubble;
      if (b && b.text !== shown) useDebate.setState({ bubble: { ...b, text: shown } });
      if (progress >= 1 && ttsDone) break;
      await delay(40);
    }

    const final = cut ? cutText(t.text, Math.max(0.15, Math.min(0.62, elapsed / total))) : t.text;
    const b = useDebate.getState().bubble;
    if (b) useDebate.setState({ bubble: { ...b, text: final, done: true } });
    if (cut) {
      useDebate.setState((s) => ({ turns: s.turns.map(x => (x.id === t.id ? { ...x, cutShort: true, text: final } : x)) }));
    }

    if (t.verdict) {
      useDebate.setState({ verdict: t.verdict });
      this.director?.finale(t.verdict.winner);
    }

    await delay((cut ? 150 : 900) / speed());
    if (in3D) await this.director?.endTurn(t, this.engine.peek());
  }
}

function cutText(text: string, frac: number) {
  return text.slice(0, Math.ceil(text.length * frac)).replace(/\s+\S*$/, '') + ' —';
}

function delay(ms: number) {
  return new Promise<void>(r => setTimeout(r, ms));
}
