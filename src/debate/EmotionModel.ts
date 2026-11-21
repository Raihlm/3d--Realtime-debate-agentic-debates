import { isDebater, teammatesOf } from './roster';
import { AgentMood, Emotion, Persona, Turn } from './types';

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

interface Grudge { value: number; reason: string }

/**
 * EmotionModel — the "logical" emotional state of every agent.
 *
 * Updated when a turn is *produced* (so the next prompt sees it); the resulting
 * snapshot is attached to the turn and applied to the UI/3D when it *plays*.
 */
export class EmotionModel {
  public moods: Record<number, AgentMood> = {};
  /** grudges[a][b] = how much a resents b. */
  private grudges: Record<number, Record<number, Grudge>> = {};
  private attackEMA = 0;
  private recentInterruptions = 0;
  public momentum = 0; // -1 con … +1 pro

  constructor(private readonly roster: Persona[]) {
    for (const p of roster) {
      this.moods[p.id] = { emotion: p.baselineEmotion, intensity: 0.35, stress: this.baselineStress(p) };
      this.grudges[p.id] = {};
    }
  }

  private persona(id: number) { return this.roster.find(p => p.id === id)!; }
  private baselineStress(p: Persona) { return 0.08 + p.volatility * 0.15 + (p.mastery === 'novice' ? 0.08 : 0); }

  private set(id: number, emotion: Emotion, intensity: number, stressDelta = 0) {
    const m = this.moods[id];
    m.emotion = emotion;
    m.intensity = clamp01(intensity);
    m.stress = clamp01(m.stress + stressDelta);
  }

  private addGrudge(a: number, b: number, amount: number, reason: string) {
    const g = this.grudges[a][b] ?? { value: 0, reason: '' };
    g.value = clamp01(g.value + amount);
    if (reason) g.reason = reason;
    this.grudges[a][b] = g;
  }

  /** How the target of an attack feels, given stress and temperament. */
  private reactionToAttack(p: Persona, stress: number, attack: number): Emotion {
    if (stress > 0.72) return p.volatility > 0.55 ? 'angry' : p.mastery === 'novice' ? 'nervous' : 'defensive';
    if (stress > 0.48) return p.mastery === 'novice' ? 'nervous' : p.volatility > 0.5 ? 'frustrated' : 'defensive';
    if (attack >= 2) return p.volatility < 0.3 ? 'smug' : 'surprised';
    return this.moods[p.id].emotion;
  }

  /** Apply the emotional consequences of a turn. Mutates state; returns snapshot. */
  public applyTurn(turn: Omit<Turn, 'moodSnapshot' | 'tension' | 'momentum' | 'id'>): void {
    const speaker = this.persona(turn.speakerId);
    const target = turn.targetId !== null ? this.persona(turn.targetId) : null;
    const attack = turn.attackLevel;
    const excerpt = turn.text.slice(0, 70).replace(/\s+/g, ' ');

    // Decay everyone toward baseline first.
    for (const p of this.roster) {
      const m = this.moods[p.id];
      const base = this.baselineStress(p);
      m.stress = clamp01(m.stress + (base - m.stress) * 0.12);
      m.intensity *= 0.85;
      if (m.intensity < 0.22) { m.emotion = p.baselineEmotion; m.intensity = 0.3; }
      for (const g of Object.values(this.grudges[p.id])) g.value *= 0.96;
    }

    // Speaker expresses what they reported.
    const venting = turn.emotion === 'angry' || turn.emotion === 'frustrated' ? 0.04 : -0.05;
    this.set(speaker.id, turn.emotion, turn.intensity, venting);

    // Attack on a target.
    if (target && target.id !== speaker.id && attack > 0) {
      const tm = this.moods[target.id];
      tm.stress = clamp01(tm.stress + attack * 0.11 * (0.55 + target.volatility));
      this.set(target.id, this.reactionToAttack(target, tm.stress, attack), 0.45 + attack * 0.15);
      this.addGrudge(target.id, speaker.id, attack * 0.18, `"${excerpt}…"`);
      // Teammates of the target bristle a bit.
      for (const id of teammatesOf(target)) {
        const p = this.persona(id);
        this.moods[id].stress = clamp01(this.moods[id].stress + attack * 0.035 * (0.5 + p.volatility));
        if (attack >= 2 && p.volatility > 0.5) this.set(id, 'frustrated', 0.45);
        this.addGrudge(id, speaker.id, attack * 0.06, '');
      }
      // Speaker's teammates enjoy a landed hit.
      for (const id of teammatesOf(speaker)) {
        if (attack >= 2) this.set(id, Math.random() < 0.5 ? 'amused' : 'confident', 0.4, -0.03);
      }
    }

    this.attackEMA = this.attackEMA * 0.7 + attack * 0.3;
    if (turn.kind === 'interruption' || turn.kind === 'comeback') this.recentInterruptions = Math.min(3, this.recentInterruptions + 1);
    else this.recentInterruptions = Math.max(0, this.recentInterruptions - 0.34);

    // Momentum from rhetoric.
    if (isDebater(speaker) && attack > 0) this.nudgeMomentum(speaker.side, 0.03 * attack * turn.intensity);

    // Kind-specific effects.
    switch (turn.kind) {
      case 'correction':
      case 'critique': {
        if (!target || !isDebater(target)) break;
        const v = turn.factCheck?.verdict;
        if (v === 'correct') {
          this.set(target.id, 'confident', 0.6, -0.12);
          this.nudgeMomentum(target.side, 0.06);
        } else {
          const harsh = v === 'false' ? 1 : 0.7;
          const tm = this.moods[target.id];
          tm.stress = clamp01(tm.stress + (0.18 + (target.mastery === 'novice' ? 0.12 : 0)) * harsh);
          const e: Emotion = target.mastery === 'novice' ? 'embarrassed' : target.volatility > 0.5 ? 'angry' : 'defensive';
          this.set(target.id, e, 0.7 + 0.2 * harsh);
          this.addGrudge(target.id, speaker.id, 0.15 * harsh, `publicly corrected you: "${excerpt}…"`);
          for (const id of teammatesOf(target)) this.set(id, 'frustrated', 0.5, 0.05);
          const opp = target.side === 'pro' ? [4, 5, 6] : [1, 2, 3];
          for (const id of opp) if (Math.random() < 0.6) this.set(id, Math.random() < 0.5 ? 'smug' : 'amused', 0.55, -0.03);
          this.nudgeMomentum(target.side, -0.12 * harsh);
        }
        break;
      }
      case 'warning': {
        if (target) {
          this.set(target.id, target.mastery === 'novice' ? 'embarrassed' : 'defensive', 0.75, 0.08);
          if (isDebater(target)) this.nudgeMomentum(target.side, -0.08);
        }
        // Order restored: room cools down.
        for (const p of this.roster) if (p.id !== target?.id) this.moods[p.id].stress = clamp01(this.moods[p.id].stress - 0.06);
        this.attackEMA *= 0.5;
        this.recentInterruptions = 0;
        break;
      }
      case 'ruling': {
        const w = turn.ruling?.winner;
        if (w === 'pro' || w === 'con') {
          const winners = w === 'pro' ? [1, 2, 3] : [4, 5, 6];
          const losers = w === 'pro' ? [4, 5, 6] : [1, 2, 3];
          for (const id of winners) this.set(id, Math.random() < 0.6 ? 'happy' : 'confident', 0.65, -0.08);
          for (const id of losers) {
            const p = this.persona(id);
            this.set(id, p.volatility > 0.55 ? 'frustrated' : p.mastery === 'novice' ? 'sad' : 'defensive', 0.6, 0.08);
          }
        }
        break;
      }
      case 'verdict': {
        const w = turn.verdict?.winner;
        if (w) {
          const winners = w === 'pro' ? [1, 2, 3] : [4, 5, 6];
          const losers = w === 'pro' ? [4, 5, 6] : [1, 2, 3];
          for (const id of winners) this.set(id, 'happy', 1, -0.4);
          for (const id of losers) {
            const p = this.persona(id);
            this.set(id, p.volatility > 0.6 ? 'angry' : 'sad', 0.85, 0.1);
          }
        }
        break;
      }
    }
  }

  private nudgeMomentum(side: string, amount: number) {
    const sign = side === 'pro' ? 1 : side === 'con' ? -1 : 0;
    this.momentum = Math.max(-1, Math.min(1, this.momentum * 0.97 + sign * amount));
  }

  public tension(): number {
    const debaters = this.roster.filter(isDebater);
    const stresses = debaters.map(p => this.moods[p.id].stress);
    const avg = stresses.reduce((a, b) => a + b, 0) / stresses.length;
    const max = Math.max(...stresses);
    const angry = debaters.filter(p => ['angry', 'frustrated'].includes(this.moods[p.id].emotion)).length / debaters.length;
    const t = 0.42 * avg + 0.18 * max + 0.2 * (this.attackEMA / 3) + 0.1 * angry + 0.1 * (this.recentInterruptions / 3);
    return Math.round(Math.max(0, Math.min(1, t * 1.35)) * 100);
  }

  public snapshot(): Record<number, AgentMood> {
    return JSON.parse(JSON.stringify(this.moods));
  }

  /** Short natural-language description of who this agent resents. */
  public grudgeText(id: number, nameOf: (id: number) => string): string {
    const list = Object.entries(this.grudges[id] ?? {})
      .filter(([, g]) => g.value > 0.15)
      .sort((a, b) => b[1].value - a[1].value)
      .slice(0, 2)
      .map(([other, g]) => `${nameOf(+other)} (${g.value > 0.5 ? 'strongly' : 'somewhat'}${g.reason ? `, they said ${g.reason}` : ''})`);
    return list.length ? `You resent ${list.join('; ')}.` : '';
  }

  public topGrudgeTarget(id: number): number | null {
    const e = Object.entries(this.grudges[id] ?? {}).sort((a, b) => b[1].value - a[1].value)[0];
    return e && e[1].value > 0.25 ? +e[0] : null;
  }
}
