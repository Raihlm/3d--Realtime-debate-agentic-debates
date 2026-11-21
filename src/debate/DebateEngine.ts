import { modelRouter } from '../llm/ModelRouter';
import type { JsonSchema } from '../llm/types';
import { useDebate } from '../store/debateStore';
import { EmotionModel } from './EmotionModel';
import {
  buildRequest, buildTopicCheck, PromptContext, SCHEMA_FACTCHECK, SCHEMA_RESPONSE, SCHEMA_RULING, SCHEMA_SPEECH,
  SCHEMA_STOP, SCHEMA_VERDICT,
} from './prompts';
import {
  AUDIENCE_IDS, CON_CAPTAIN, CON_IDS, isDebater, JURY_ID, opponentsOf, PRO_CAPTAIN, PRO_IDS, USER_ID, userPersona,
} from './roster';
import {
  Emotion, EMOTIONS, FactVerdict, OffTopicPolicy, Persona, SessionConfig, TeamScores, Turn, TurnKind, VerdictData,
} from './types';

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** Models sometimes answer 0-10 or 0-100 instead of 0-1. */
const normIntensity = (v: number) => clamp01(v > 10 ? v / 100 : v > 1 ? v / 10 : v);
const num = (v: any, d: number) => (typeof v === 'number' && isFinite(v) ? v : typeof v === 'string' && !isNaN(+v) ? +v : d);

/** Log ids for non-agent LLM calls. */
export const TOPIC_CHECK_LOG_ID = -2;

/** Thrown inside the script when the jury stops the debate. */
class StopDebate extends Error {}

/** Strikes per team before the jury stops the debate. */
const MAX_STRIKES: Record<OffTopicPolicy, number> = { strict: 2, normal: 3, lenient: Infinity };

interface SpeakOpts {
  target?: number;
  minAttack?: number;
  window?: number;
  offTopic?: Turn['offTopic'];
}

/**
 * DebateEngine — produces turns (LLM calls) following the debate script and
 * dynamically injects interruptions, moderator warnings, audience fact-checks,
 * user interjections (with accept/refuse responses) and off-topic enforcement.
 *
 * Runs at most one turn ahead of playback (back-pressure via the queue).
 */
export class DebateEngine {
  private queue: Turn[] = [];
  private history: Turn[] = [];
  private emotions: EmotionModel;
  private abort = new AbortController();
  private turnId = 0;
  private finished = false;
  private listeners: (() => void)[] = [];
  private retryResolver: (() => void) | null = null;
  private readonly roster: Persona[];

  private phase = 'Opening';
  private round = 0;
  private roundInterrupts = 0;
  private roundCorrections = 0;
  private lastWarningAt = -10;
  private scores = { pro: 0, con: 0 };
  private roundScores: { pro: number; con: number }[] = [];
  private warnings: Record<number, number> = {};

  // v2
  private strikes = { pro: 0, con: 0 };
  private mainStep = 0;
  private readonly totalSteps: number;
  /** Pending user interjection: playback holds until the response is ready. */
  private gate: { userTurnId: number; taken: boolean } | null = null;
  /** Debater responses to the user that still need a topic check (run by the main script). */
  private pendingTopicChecks: Turn[] = [];
  public stoppedByJury = false;

  constructor(private readonly cfg: SessionConfig) {
    this.roster = [...cfg.roster, userPersona(cfg.userName)];
    this.emotions = new EmotionModel(this.roster);
    // intro + 2 openings + rounds × (4 speeches + ruling) + 2 critiques + 2 closings + verdict
    this.totalSteps = 1 + 2 + cfg.rounds * 5 + 2 + 2 + 1;
  }

  public initialMoods() { return this.emotions.snapshot(); }
  public cast(): Persona[] { return this.roster; }
  public get progress(): number { return Math.round((this.mainStep / this.totalSteps) * 100); }
  public get awaitingResponse(): boolean { return this.gate !== null; }

  // ── Queue API (consumed by the player) ───────────────────────

  public peek(): Turn | undefined { return this.queue[0]; }

  public async next(): Promise<Turn | null> {
    while (true) {
      const head = this.queue[0];
      // After the user's line has played, hold until the addressed agent has answered.
      const holding = this.gate?.taken && head?.kind !== 'response';
      if (head && !holding) {
        this.queue.shift();
        if (this.gate && head.id === this.gate.userTurnId) this.gate.taken = true;
        this.notify();
        return head;
      }
      if (!head && (this.finished || this.abort.signal.aborted) && !this.gate) return null;
      await this.waitChange();
    }
  }

  private notify() { const l = this.listeners; this.listeners = []; l.forEach(f => f()); }
  private waitChange() { return new Promise<void>(r => this.listeners.push(r)); }

  private async emit(t: Turn) {
    this.queue.push(t);
    this.history.push(t);
    this.notify();
    // Back-pressure: don't generate further until this turn starts playing.
    while (this.queue.length > 0 && !this.abort.signal.aborted) await this.waitChange();
  }

  public stop() {
    this.abort.abort();
    this.finished = true;
    this.gate = null;
    this.retryResolver?.();
    this.notify();
  }

  public retry() {
    this.retryResolver?.();
    this.retryResolver = null;
  }

  // ── v2: user interjections ───────────────────────────────────

  /**
   * The human audience member interrupts or comments. Their line is queued immediately
   * (ahead of any pre-generated turn) and the addressed agent decides to accept or refuse.
   */
  public userInterject(text: string, targetId: number | null, mode: 'interrupt' | 'comment', currentSpeakerId: number | null): Turn | null {
    if (this.gate || this.finished || !text.trim()) return null;
    let target = targetId ?? currentSpeakerId ?? JURY_ID;
    if (target === USER_ID) target = JURY_ID;

    const turn: Turn = {
      id: ++this.turnId,
      kind: 'user',
      phase: this.phase,
      round: this.round,
      speakerId: USER_ID,
      targetId: target,
      text: text.trim(),
      thought: '',
      emotion: mode === 'interrupt' ? 'confident' : 'calm',
      intensity: 0.5,
      attackLevel: mode === 'interrupt' ? 1 : 0,
      userMode: mode,
      moodSnapshot: {},
      tension: 0,
      momentum: 0,
      model: null,
    };
    this.emotions.applyTurn(turn);
    this.stamp(turn);

    this.queue.unshift(turn);
    this.history.push(turn);
    this.gate = { userTurnId: turn.id, taken: false };
    useDebate.setState({ awaitingUser: true });
    this.notify();
    void this.respondToUser(turn);
    return turn;
  }

  private async respondToUser(u: Turn) {
    const responder = this.p(u.targetId!);
    const user = this.p(USER_ID);
    const how = u.userMode === 'interrupt' ? 'just INTERRUPTED' : 'raised a comment to';
    let task: string;
    if (responder.side === 'jury') {
      task = `${user.name}, a member of the audience, ${how} the debate: "${u.text}". As moderator you decide: ACCEPT (allow it — answer briefly or put the point to the relevant team by name) or REFUSE (rule it out of order: off-topic, disruptive, or simply not the audience's turn). Set "decision" accordingly.`;
    } else if (responder.side === 'audience') {
      task = `${user.name}, another audience member, ${how} you: "${u.text}". You may ACCEPT (engage with it) or REFUSE (dismiss it / say this is not the time). Set "decision".`;
    } else {
      task = `${user.name}, a member of the audience, ${how} you: "${u.text}". You have the right to ACCEPT (engage with the point in character — agree, rebut or answer it) or REFUSE (decline to yield the floor or dismiss it, e.g. if it is off-topic, hostile, or you are mid-argument). Decide based on your personality, your stress, and whether answering helps your side. If it would drag you away from the motion, consider refusing. Set "decision".`;
    }
    try {
      const t = await this.produce(responder.id, 'response', task, SCHEMA_RESPONSE, { target: USER_ID });
      const idx = this.queue.findIndex(x => x.id === u.id);
      this.queue.splice(idx + 1, 0, t); // right after the user's line (or at the front if it already played)
      this.history.push(t);
      if (isDebater(responder) && t.decision === 'accept') this.pendingTopicChecks.push(t);
    } catch (e: any) {
      if (e?.name !== 'AbortError') console.error('[DebateEngine] response failed', e);
    } finally {
      this.gate = null;
      useDebate.setState({ awaitingUser: false });
      this.notify();
    }
  }

  // ── Main script ──────────────────────────────────────────────

  public async run(): Promise<void> {
    try {
      await this.script();
    } catch (e: any) {
      if (e instanceof StopDebate) this.stoppedByJury = true;
      else if (e?.name !== 'AbortError') console.error('[DebateEngine]', e);
    } finally {
      this.finished = true;
      useDebate.setState({ thinkingId: null });
      this.notify();
    }
  }

  private async script() {
    const R = this.cfg.rounds;
    const P = (id: number) => this.p(id);

    // 1. Opening
    this.setPhase('Opening', 0);
    await this.mainSpeak(JURY_ID, 'intro',
      `Open the debate. Welcome everyone, state the motion, introduce both teams by name (Team Pro: ${PRO_IDS.map(i => P(i).name).join(', ')}; Team Con: ${CON_IDS.map(i => P(i).name).join(', ')}), remind them you will not tolerate personal attacks or drifting off the motion, and invite ${P(PRO_CAPTAIN).name} to open.`);

    const op1 = await this.mainSpeak(PRO_CAPTAIN, 'opening',
      'Deliver your team\'s opening statement. Frame the motion in your favour, give your 2 strongest arguments, and take one early jab at Team Con.');
    await this.reactions(op1, false);
    const op2 = await this.mainSpeak(CON_CAPTAIN, 'opening',
      `Deliver your team's opening statement. Dismantle ${P(PRO_CAPTAIN).name}'s framing directly (quote them), then give your 2 strongest arguments against the motion.`);
    await this.reactions(op2, false);

    // 2. Clash rounds
    const proSeq = [2, 3, 1], conSeq = [5, 6, 4];
    for (let r = 1; r <= R; r++) {
      this.setPhase('Clash', r);
      this.roundInterrupts = 0;
      this.roundCorrections = 0;
      const a = proSeq[((r - 1) * 2) % 3], b = proSeq[((r - 1) * 2 + 1) % 3];
      const c = conSeq[((r - 1) * 2) % 3], d = conSeq[((r - 1) * 2 + 1) % 3];
      const order = r % 2 === 1 ? [a, c, b, d] : [c, a, d, b];
      for (let i = 0; i < order.length; i++) {
        const t = await this.mainSpeak(order[i], 'rebuttal', this.rebuttalTask(order[i]));
        await this.reactions(t, i === order.length - 1);
      }
      await this.ruling(r);
    }

    // 3. Audience floor
    this.setPhase('Audience Floor', 0);
    for (const aud of AUDIENCE_IDS) {
      const t = await this.mainSpeak(aud, 'critique',
        `The moderator gives you the floor. Critique the debate so far: pick the single most wrong, exaggerated, fallacious or off-topic claim made by ANY debater (target them by exact name), say precisely what is wrong and what the truth is. Then add one blunt observation about the other team too. Be honest — if a claim was actually correct, you may say so.`,
        SCHEMA_FACTCHECK, { window: 20 });
      if (t.targetId !== null && isDebater(this.p(t.targetId))) {
        const r = await this.speak(t.targetId, 'reply',
          `${this.p(aud).name} just publicly criticised you from the audience. You may ACCEPT (engage: defend yourself or concede gracefully) or REFUSE (refuse to dignify it / say the audience is out of line). Your current emotion should show. Set "decision".`,
          SCHEMA_RESPONSE, { target: aud });
        await this.checkTopic(r);
      }
    }

    // 4. Closing
    this.setPhase('Closing', 0);
    const cl1 = await this.mainSpeak(CON_CAPTAIN, 'closing',
      'Closing statement for Team Con: summarise why you won, neutralise the most damaging point against you, and end with a memorable line.', SCHEMA_SPEECH, { window: 16 });
    await this.reactions(cl1, false, { noCorrection: true });
    const cl2 = await this.mainSpeak(PRO_CAPTAIN, 'closing',
      `Closing statement for Team Pro: summarise why you won, answer ${P(CON_CAPTAIN).name.split(' ')[0]}'s closing directly, and end with a memorable line.`,
      SCHEMA_SPEECH, { window: 16 });
    await this.checkTopic(cl2);

    // 5. Verdict
    this.setPhase('Verdict', 0);
    const warnList = Object.entries(this.warnings).map(([id, n]) => `${P(+id).name}: ${n}`).join(', ') || 'none';
    const strikeList = `Team Pro ${this.strikes.pro}, Team Con ${this.strikes.con}`;
    await this.mainSpeak(JURY_ID, 'verdict',
      `Deliver the FINAL VERDICT. Weigh argument quality, evidence (penalise claims the audience showed were false), rebuttal and conduct (formal warnings: ${warnList}; off-topic strikes: ${strikeList}). Running round scores: Team Pro ${this.scores.pro}, Team Con ${this.scores.con}. Announce the winning team (and say clearly what that means for the motion: a Pro win means the motion carries, a Con win means it falls), name the MVP, and give one blunt criticism to each team. Be dramatic but fair.`,
      SCHEMA_VERDICT, { window: 26 });
  }

  // ── Tasks ────────────────────────────────────────────────────

  private rebuttalTask(id: number): string {
    const me = this.p(id);
    const lastOpp = [...this.history].reverse().find(t => opponentsOf(me.side).includes(t.speakerId));
    const grudge = this.emotions.topGrudgeTarget(id);
    const mood = this.emotions.moods[id];
    const parts = [
      lastOpp
        ? `Rebut ${this.p(lastOpp.speakerId).name}'s last point directly (quote or paraphrase it), then push one NEW argument for your side.`
        : 'Attack the other team\'s case and push one new argument for your side.',
    ];
    if (grudge !== null && grudge !== lastOpp?.speakerId && opponentsOf(me.side).includes(grudge)) {
      parts.push(`You still haven't let go of what ${this.p(grudge).name} said — you may hit back at them too.`);
    }
    if (mood.stress > 0.6) parts.push('You are rattled; it shows.');
    // Hot-headed novices sometimes lose the thread — gives the jury something to enforce.
    if (me.mastery === 'novice' && me.volatility > 0.6 && mood.stress > 0.5 && Math.random() < 0.3) {
      parts.push('You are so worked up that you drift into a personal tangent only loosely related to the motion.');
    }
    const tm = this.history.filter(t => t.kind === 'correction' && t.targetId === id && t.factCheck?.verdict !== 'correct');
    if (tm.length) parts.push('You were publicly fact-checked earlier — you are either doubling down or trying to save face.');
    const strikes = me.side === 'pro' ? this.strikes.pro : this.strikes.con;
    if (strikes > 0) parts.push(`Your team already has ${strikes} off-topic strike(s) from the jury.`);
    return parts.join(' ');
  }

  /** Dynamic reactions after a debater speaks: topic check, interruptions, warnings, fact-checks. */
  private async reactions(t: Turn, lastInRound: boolean, opts: { noCorrection?: boolean } = {}) {
    const speaker = this.p(t.speakerId);
    if (!isDebater(speaker)) return;

    const warnedOffTopic = await this.checkTopic(t);
    const tension = this.emotions.tension();

    // 1. Interruption by an opponent.
    const opps = opponentsOf(speaker.side);
    const interrupter = t.targetId !== null && opps.includes(t.targetId)
      ? t.targetId
      : opps.slice().sort((x, y) => this.emotions.moods[y].stress * this.p(y).volatility - this.emotions.moods[x].stress * this.p(x).volatility)[0];
    const im = this.emotions.moods[interrupter];
    let pInt = clamp01(0.08 + im.stress * this.p(interrupter).volatility * 0.9 + t.attackLevel * 0.13) * (0.6 + (tension / 100) * 0.8);
    pInt = Math.min(0.8, pInt);
    if (lastInRound && this.roundInterrupts === 0 && this.round > 0) pInt = Math.max(pInt, 0.85);
    if (!warnedOffTopic && this.roundInterrupts < 2 && (t.attackLevel >= 1 || tension > 45) && Math.random() < pInt) {
      this.roundInterrupts++;
      await this.speak(interrupter, 'interruption',
        `INTERRUPT ${speaker.name} right now, mid-sentence. You can't let that last remark stand. Cut in with one sharp line.`,
        SCHEMA_SPEECH, { target: speaker.id, minAttack: 1 });
      const sm = this.emotions.moods[speaker.id];
      if (Math.random() < 0.35 + sm.stress * 0.45) {
        const cb = await this.speak(speaker.id, 'comeback',
          `${this.p(interrupter).name} just interrupted you. You may ACCEPT the interruption (engage with their point and hit back) or REFUSE it (refuse to yield — "I have the floor!" — and push on). Decide in character. Set "decision".`,
          SCHEMA_RESPONSE, { target: interrupter, minAttack: 1 });
        await this.checkTopic(cb);
      }
    }

    // 2. Moderator call to order.
    const recent = this.history.slice(-3);
    const offender = recent
      .filter(x => isDebater(this.p(x.speakerId)))
      .map(x => ({ x, heat: x.attackLevel * 0.25 + (x.emotion === 'angry' ? x.intensity : 0) + (x.kind === 'interruption' ? 0.25 : 0) }))
      .sort((a, b) => b.heat - a.heat)[0];
    const turnsSinceWarn = this.history.length - this.lastWarningAt;
    const heated = offender && (offender.heat >= 1.0 || this.emotions.tension() > 76);
    if (heated && turnsSinceWarn >= 5) {
      this.lastWarningAt = this.history.length;
      const o = this.p(offender.x.speakerId);
      this.warnings[o.id] = (this.warnings[o.id] ?? 0) + 1;
      const formal = this.warnings[o.id] >= 2 ? ' This is their SECOND warning — announce a conduct penalty for their team.' : '';
      await this.speak(JURY_ID, 'warning',
        `Things are getting out of hand. Call ${o.name} to order firmly, by name, referencing what they just did ("${offender.x.text.slice(0, 60)}…"). Issue a formal warning.${formal}`,
        SCHEMA_SPEECH, { target: o.id });
    }

    // 3. Audience fact-check / criticism.
    if (opts.noCorrection) return;
    const risk = { novice: 0.55, intermediate: 0.3, expert: 0.12, scholar: 0.05 }[speaker.mastery] + (t.intensity > 0.7 ? 0.08 : 0);
    let pCorr = risk;
    if (lastInRound && this.roundCorrections === 0 && this.round > 0) pCorr = Math.max(pCorr, 0.8);
    if (this.roundCorrections < 2 && Math.random() < pCorr) {
      this.roundCorrections++;
      const numeric = /\d|percent|%|study|studies|research|data|statistic/i.test(t.text);
      const aud = numeric ? AUDIENCE_IDS[0] : AUDIENCE_IDS[Math.random() < 0.5 ? 0 : 1];
      const c = await this.speak(aud, 'correction',
        `Stand up from the audience and fact-check ${speaker.name}'s last statement: "${t.text}". Identify the weakest, most exaggerated or false claim (or the logical fallacy) and correct it precisely. If it was genuinely correct, say so — but you are hard to impress.`,
        SCHEMA_FACTCHECK, { target: speaker.id });
      if (c.factCheck?.verdict !== 'correct' && Math.random() < 0.45 + speaker.volatility * 0.35) {
        const r = await this.speak(speaker.id, 'reply',
          `${this.p(aud).name} from the audience just corrected you in front of everyone. You may ACCEPT the interruption (engage with the correction — concede or argue the substance) or REFUSE it (refuse to take questions from the audience and carry on). Decide in character. Set "decision".`,
          SCHEMA_RESPONSE, { target: aud });
        await this.checkTopic(r);
      }
    }
  }

  // ── v2: off-topic enforcement ────────────────────────────────

  /**
   * Ask the jury (on the local model, to save Gemini quota) whether a debater stayed on the motion.
   * Issues a topic warning, or stops the debate when the team runs out of strikes.
   * Returns true when a warning was issued.
   */
  private async checkTopic(t: Turn | undefined): Promise<boolean> {
    if (!t) return false;
    const speaker = this.p(t.speakerId);
    if (!isDebater(speaker) || t.text.split(/\s+/).length < 6) return false;
    if (t.decision === 'refuse' && t.kind !== 'response') return false;

    let data: any;
    try {
      const res = await modelRouter.generateJSON(TOPIC_CHECK_LOG_ID, 'ollama', buildTopicCheck(this.p(JURY_ID), speaker, t.text, this.ctx()), this.abort.signal);
      data = res.data;
    } catch (e: any) {
      if (e?.name === 'AbortError') throw e;
      return false; // never block the debate on a failed check
    }
    const onTopic = data.on_topic === true || data.on_topic === 'true';
    const severity: 'none' | 'minor' | 'major' = ['minor', 'major'].includes(data.severity) ? data.severity : onTopic ? 'none' : 'minor';
    if (onTopic && severity !== 'major') return false;

    const policy = this.cfg.offTopicPolicy;
    const side = speaker.side as 'pro' | 'con';
    const max = MAX_STRIKES[policy];
    const prev = this.strikes[side];
    let next = prev + (severity === 'major' && policy !== 'lenient' ? 2 : 1);
    // A team always gets at least one warning before the jury can stop the debate.
    if (prev === 0 && max !== Infinity) next = Math.min(next, max - 1);
    this.strikes[side] = next;
    const reason = String(data.reason ?? 'Drifted away from the motion').slice(0, 200);
    const offTopic = { offenderId: speaker.id, strike: this.strikes[side], maxStrikes: max === Infinity ? 0 : max, reason };

    if (this.strikes[side] >= max) {
      await this.stopDebate(speaker, offTopic);
      throw new StopDebate();
    }
    const remaining = max === Infinity ? '' : ` Their team now has ${this.strikes[side]} of ${max} strikes — at ${max} you will stop the debate.`;
    await this.speak(JURY_ID, 'topic_warning',
      `${speaker.name} has drifted off the motion (${reason}). Cut them off firmly by name, restate the motion, and order them back to it.${remaining}`,
      SCHEMA_SPEECH, { target: speaker.id, offTopic });
    return true;
  }

  private async stopDebate(offender: Persona, offTopic: NonNullable<Turn['offTopic']>) {
    this.setPhase('Stopped', this.round);
    const losing = offender.side as 'pro' | 'con';
    const winner: 'pro' | 'con' = losing === 'pro' ? 'con' : 'pro';
    const t = await this.speak(JURY_ID, 'stop',
      `STOP THE DEBATE NOW. ${offender.name}'s team (${losing === 'pro' ? 'Team Pro' : 'Team Con'}) has repeatedly left the motion (${offTopic.reason}). Announce that you are ending the debate, explain why, and declare that ${winner === 'pro' ? 'Team Pro' : 'Team Con'} wins by forfeit. Name the best debater so far.`,
      SCHEMA_STOP, { target: offender.id, offTopic, window: 16 });
    void t;
  }

  private forfeitVerdict(offenderSide: 'pro' | 'con', mvp: string, bestMoment: string): VerdictData {
    const avg = (k: 'pro' | 'con') => this.roundScores.length
      ? Math.round(this.roundScores.reduce((a, r) => a + r[k], 0) / this.roundScores.length) : 5;
    const sc = (k: 'pro' | 'con'): TeamScores => ({
      argument: avg(k), evidence: avg(k), rebuttal: avg(k), conduct: k === offenderSide ? 1 : 7,
    });
    return { winner: offenderSide === 'pro' ? 'con' : 'pro', pro: sc('pro'), con: sc('con'), mvp, bestMoment };
  }

  private async ruling(r: number) {
    const t = await this.mainSpeak(JURY_ID, 'ruling',
      `Round ${r} is over. Give a short ruling: which team won this round and why, the best and the worst moment. Score each team 0-10 for this round. Be blunt.`,
      SCHEMA_RULING, { window: 14 });
    if (t.ruling) {
      this.scores.pro += t.ruling.pro;
      this.scores.con += t.ruling.con;
      this.roundScores.push({ pro: t.ruling.pro, con: t.ruling.con });
    }
  }

  // ── Turn production ──────────────────────────────────────────

  /** A planned step of the script (counts toward progress). */
  private async mainSpeak(id: number, kind: TurnKind, task: string, schema: JsonSchema = SCHEMA_SPEECH, opts: SpeakOpts = {}) {
    // Debater answers to the user are topic-checked here, in script order.
    while (this.pendingTopicChecks.length) await this.checkTopic(this.pendingTopicChecks.shift());
    this.mainStep++;
    return this.speak(id, kind, task, schema, opts);
  }

  private async speak(id: number, kind: TurnKind, task: string, schema: JsonSchema = SCHEMA_SPEECH, opts: SpeakOpts = {}): Promise<Turn> {
    const turn = await this.produce(id, kind, task, schema, opts);
    await this.emit(turn);
    return turn;
  }

  private ctx(window?: number): PromptContext {
    return {
      topic: this.cfg.topic,
      language: this.cfg.language,
      roster: this.roster,
      emotions: this.emotions,
      history: this.history,
      phase: this.phase,
      round: this.round,
      totalRounds: this.cfg.rounds,
      window,
    };
  }

  /** Generate a turn (LLM call + parsing + emotional effects) without queueing it. */
  private async produce(id: number, kind: TurnKind, task: string, schema: JsonSchema, opts: SpeakOpts): Promise<Turn> {
    const persona = this.p(id);
    const req = buildRequest(persona, this.ctx(opts.window), kind, task, schema);
    const preferred = this.cfg.assignments[id] ?? 'ollama';

    useDebate.setState({ thinkingId: id });
    let result: Awaited<ReturnType<typeof modelRouter.generateJSON>>;
    while (true) {
      try {
        result = await modelRouter.generateJSON(id, preferred, req, this.abort.signal);
        break;
      } catch (e: any) {
        if (e?.name === 'AbortError') throw e;
        // Every model failed: surface to the UI and wait for "Retry".
        useDebate.setState({ status: 'error', errorMessage: e?.message ?? String(e) });
        await new Promise<void>(r => (this.retryResolver = r));
        if (this.abort.signal.aborted) throw new DOMException('Aborted', 'AbortError');
        useDebate.setState({ status: 'running', errorMessage: null });
      }
    }
    if (useDebate.getState().thinkingId === id) useDebate.setState({ thinkingId: null });

    const d = result.data;
    const mood = this.emotions.moods[id];
    const emotion: Emotion = (EMOTIONS as readonly string[]).includes(d.emotion) ? d.emotion : mood.emotion;
    let attack = Math.round(Math.max(0, Math.min(3, num(d.attack_level, 1))));
    if (opts.minAttack !== undefined) attack = Math.max(attack, opts.minAttack);
    if (persona.side === 'jury' || kind === 'ruling') attack = Math.min(attack, 1);

    let targetId = opts.target ?? this.resolveName(d.target, id);
    if (kind === 'critique' && targetId === null) targetId = this.resolveName(d.claim_checked, id);

    const turn: Turn = {
      id: ++this.turnId,
      kind,
      phase: this.phase,
      round: this.round,
      speakerId: id,
      targetId,
      text: String(d.speech).trim(),
      thought: String(d.inner_thought ?? '').trim(),
      emotion,
      intensity: normIntensity(num(d.intensity, 0.5)),
      attackLevel: attack,
      moodSnapshot: {},
      tension: 0,
      momentum: 0,
      model: result.usage,
      offTopic: opts.offTopic,
    };

    if (schema === SCHEMA_RESPONSE) {
      turn.decision = d.decision === 'refuse' ? 'refuse' : 'accept';
    }
    if (schema === SCHEMA_FACTCHECK) {
      const v: FactVerdict = ['correct', 'misleading', 'false', 'weak_logic'].includes(d.verdict) ? d.verdict : 'misleading';
      turn.factCheck = { claim: String(d.claim_checked ?? ''), verdict: v };
    }
    if (schema === SCHEMA_RULING) {
      const pro = Math.round(Math.max(0, Math.min(10, num(d.pro_score, 5))));
      const con = Math.round(Math.max(0, Math.min(10, num(d.con_score, 5))));
      const w = ['pro', 'con', 'tie'].includes(d.round_winner) ? d.round_winner : pro > con ? 'pro' : con > pro ? 'con' : 'tie';
      turn.ruling = { winner: w, pro, con };
    }
    if (schema === SCHEMA_VERDICT) {
      const sc = (o: any): TeamScores => ({
        argument: Math.round(num(o?.argument, 5)), evidence: Math.round(num(o?.evidence, 5)),
        rebuttal: Math.round(num(o?.rebuttal, 5)), conduct: Math.round(num(o?.conduct, 5)),
      });
      const pro = sc(d.pro_scores), con = sc(d.con_scores);
      const sum = (s: TeamScores) => s.argument + s.evidence + s.rebuttal + s.conduct;
      const winner = d.winner === 'pro' || d.winner === 'con' ? d.winner : sum(pro) >= sum(con) ? 'pro' : 'con';
      turn.verdict = { winner, pro, con, mvp: String(d.mvp ?? ''), bestMoment: String(d.best_moment ?? '') };
    }
    if (schema === SCHEMA_STOP && opts.offTopic) {
      const side = this.p(opts.offTopic.offenderId).side as 'pro' | 'con';
      turn.verdict = this.forfeitVerdict(side, String(d.mvp ?? ''), String(d.best_moment ?? ''));
    }

    this.emotions.applyTurn(turn);
    if (kind === 'topic_warning' || kind === 'stop') {
      // Being publicly cut off by the judge stings.
      const m = this.emotions.moods[opts.target!];
      if (m) { m.stress = clamp01(m.stress + 0.15); m.emotion = this.p(opts.target!).mastery === 'novice' ? 'embarrassed' : 'defensive'; m.intensity = 0.8; }
    }
    this.stamp(turn);
    return turn;
  }

  private stamp(turn: Turn) {
    turn.moodSnapshot = this.emotions.snapshot();
    turn.tension = this.emotions.tension();
    turn.momentum = this.emotions.momentum;
    turn.progress = turn.kind === 'verdict' ? 100 : this.progress;
  }

  private resolveName(raw: any, selfId: number): number | null {
    if (typeof raw !== 'string' || !raw.trim()) return null;
    const s = raw.toLowerCase();
    for (const p of this.roster) {
      if (p.id === selfId) continue;
      const parts = p.name.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !['prof', 'judge'].includes(w));
      if (s.includes(p.name.toLowerCase()) || parts.some(w => s.includes(w))) return p.id;
    }
    return null;
  }

  private setPhase(phase: string, round: number) {
    this.phase = phase;
    this.round = round;
  }

  private p(id: number): Persona {
    return this.roster.find(x => x.id === id)!;
  }
}
