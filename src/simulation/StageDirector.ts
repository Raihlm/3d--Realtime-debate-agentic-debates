import * as THREE from 'three/webgpu';
import type { IStageDirector } from '../debate/DebateSession';
import { AGENT_COUNT, AUDIENCE_IDS, CON_IDS, JURY_ID, PRO_IDS } from '../debate/roster';
import { AgentMood, Emotion, Turn } from '../debate/types';
import { useSettings } from '../store/settingsStore';
import { AgentBehavior, CharacterStateKey, ExpressionKey } from '../types';
import { CharacterController } from './CharacterController';
import { Stage } from './core/Stage';
import { ArenaLayout } from './world/ArenaBuilder';

const EXPRESSION_FOR: Record<Emotion, ExpressionKey> = {
  calm: 'calm', confident: 'confident', smug: 'smug', happy: 'happy', amused: 'amused', surprised: 'surprised',
  nervous: 'nervous', defensive: 'defensive', frustrated: 'frustrated', angry: 'angry', embarrassed: 'embarrassed', sad: 'sad',
};

const TINTS: Partial<Record<Emotion, { color: THREE.Color; max: number }>> = {
  angry: { color: new THREE.Color('#ff1e1e'), max: 0.55 },
  frustrated: { color: new THREE.Color('#ff7a1e'), max: 0.3 },
  embarrassed: { color: new THREE.Color('#ff6fa0'), max: 0.4 },
  nervous: { color: new THREE.Color('#e9edf5'), max: 0.35 },
  sad: { color: new THREE.Color('#7d86a8'), max: 0.3 },
  happy: { color: new THREE.Color('#ffe066'), max: 0.2 },
};

const STANDING_IDS = [JURY_ID, ...PRO_IDS, ...CON_IDS];

/**
 * StageDirector — translates debate events into 3D choreography:
 * walking to the lectern, standing up from the gallery, facing whoever is
 * talking, emotion faces, body flushes and reaction gestures.
 */
export class StageDirector implements IStageDirector {
  private moods: Record<number, AgentMood> = {};
  private prevMoods: Record<number, AgentMood> = {};
  private speakerId: number | null = null;
  private tintAmount: Record<number, number> = {};
  private tintTarget: Record<number, { color: THREE.Color | null; amount: number }> = {};
  private away = new Set<number>(); // agents not at their home spot
  private enforceTimer = 0;
  private finaleWinner: 'pro' | 'con' | null = null;

  constructor(
    private readonly controller: CharacterController,
    private readonly layout: ArenaLayout,
    private readonly stage: Stage,
  ) {
    this.placeAtHome();
  }

  // ── Setup ──────────────────────────────────────────────────

  private placeAtHome() {
    const cm = this.controller.characterManager;
    for (const [idStr, spot] of Object.entries(this.layout.home)) {
      const id = +idStr;
      this.controller.cancelMovement(id);
      cm.setPositionAndZeroVelocity(id, spot.pos);
      cm.setOrientation(id, spot.quat);
      if (spot.seated && spot.poiId) {
        this.controller.poiManager.releaseAll(id);
        this.controller.poiManager.occupy(spot.poiId, id);
        this.controller.setPhysicsMode(id, AgentBehavior.SEATED);
        this.controller.play(id, 'sit_idle');
      } else {
        this.controller.setPhysicsMode(id, AgentBehavior.IDLE);
        this.controller.play(id, 'idle');
      }
      this.controller.setSpeaking(id, false);
    }
    this.away.clear();
  }

  public reset(): void {
    this.speakerId = null;
    this.finaleWinner = null;
    this.moods = {};
    this.prevMoods = {};
    this.placeAtHome();
    this.stage.setFollowTarget(null);
  }

  // ── IStageDirector ─────────────────────────────────────────

  public applyMoods(moods: Record<number, AgentMood>): void {
    this.prevMoods = this.moods;
    // Only agents with a 3D body (the human user has none).
    this.moods = Object.fromEntries(Object.entries(moods).filter(([k]) => +k < AGENT_COUNT));
    for (const [idStr, m] of Object.entries(this.moods)) {
      const id = +idStr;
      const tint = TINTS[m.emotion];
      this.tintTarget[id] = tint ? { color: tint.color, amount: tint.max * Math.min(1, m.intensity * 1.1) } : { color: null, amount: 0 };

      // Reaction gestures for standing listeners on a strong emotional change.
      const prev = this.prevMoods[id];
      if (id === this.speakerId || !prev || this.isSeated(id) || this.away.has(id)) continue;
      const changed = prev.emotion !== m.emotion && m.intensity > 0.55;
      if (!changed) continue;
      const gesture: CharacterStateKey | null =
        m.emotion === 'embarrassed' || m.emotion === 'sad' ? 'embarrassed'
          : m.emotion === 'surprised' ? 'look_around'
            : m.emotion === 'happy' || m.emotion === 'amused' ? 'happy'
              : null;
      if (gesture && Math.random() < 0.75) this.controller.play(id, gesture);
    }
  }

  public setThinking(_id: number | null): void { /* UI shows the thinking bubble */ }

  /** The human (in the audience, toward the camera) addressed someone: they turn to the gallery. */
  public reactToUser(targetId: number | null): void {
    this.speakerId = null;
    if (targetId === null || targetId >= AGENT_COUNT) return;
    const id = targetId;
    if (!this.isSeated(id) && !this.away.has(id) && !this.controller.isMoving(id)) {
      // face the audience gallery (south)
      const p = this.controller.getCPUPosition(id);
      if (p) this.controller.characterManager.setFacing(id, -p.x * 0.3, 3.5 - p.z);
      this.controller.play(id, 'look_around');
    }
  }

  public async beginTurn(t: Turn): Promise<void> {
    const id = t.speakerId;
    this.speakerId = id;

    const isDebater = PRO_IDS.includes(id) || CON_IDS.includes(id);
    if (isDebater && (t.kind === 'opening' || t.kind === 'closing')) {
      await this.walkTo(id, this.layout.lectern.pos, this.layout.lectern.quat);
    } else if (AUDIENCE_IDS.includes(id)) {
      const s = this.layout.standSpot[id];
      await this.walkTo(id, s.pos, s.quat);
    }

    // Face the target (unless at the lectern, which faces the room).
    if (t.targetId !== null && t.targetId < AGENT_COUNT && !(isDebater && (t.kind === 'opening' || t.kind === 'closing'))) this.face(id, t.targetId);

    const talk: CharacterStateKey =
      t.emotion === 'angry' || (t.emotion === 'frustrated' && t.intensity > 0.6) ? 'angry_talk'
        : t.emotion === 'nervous' || t.emotion === 'embarrassed' ? 'nervous_talk'
          : 'talk';
    this.controller.play(id, talk);
    this.controller.characterManager.setExpression(id, EXPRESSION_FOR[t.emotion]);
    this.controller.setSpeaking(id, true);

    // The target visibly reacts to being addressed.
    if (t.targetId !== null && t.targetId < AGENT_COUNT && t.attackLevel >= 2 && !this.isSeated(t.targetId) && !this.away.has(t.targetId)) {
      this.controller.play(t.targetId, t.attackLevel >= 3 ? 'look_around' : 'listen');
    }
  }

  public async endTurn(t: Turn, next: Turn | undefined): Promise<void> {
    const id = t.speakerId;
    this.controller.setSpeaking(id, false);
    this.speakerId = null;
    if (this.finaleWinner) return;

    const continuing = next && next.speakerId === id && (next.kind === t.kind);
    if (continuing) return;

    if (this.away.has(id)) {
      const home = this.layout.home[id];
      if (home.seated && home.poiId) {
        // back to the gallery chair
        this.controller.walkToPoi(id, home.poiId, () => this.away.delete(id));
      } else {
        this.controller.moveTo(id, home.pos, 'listen', () => this.away.delete(id), undefined, home.quat);
      }
    } else if (!this.isSeated(id)) {
      this.controller.play(id, 'listen');
    }
  }

  public finale(winner: 'pro' | 'con'): void {
    this.finaleWinner = winner;
    const winners = winner === 'pro' ? PRO_IDS : CON_IDS;
    const losers = winner === 'pro' ? CON_IDS : PRO_IDS;
    setTimeout(() => {
      for (const id of winners) this.controller.play(id, 'happy_loop');
      for (const id of losers) this.controller.play(id, 'sad_loop');
      this.controller.play(JURY_ID, 'wave');
    }, 600);
  }

  // ── Helpers ────────────────────────────────────────────────

  private isSeated(id: number) {
    const s = this.controller.getState(id);
    return s === 'sit_idle' || s === 'sit_down' || s === 'sit_work';
  }

  private walkTo(id: number, pos: THREE.Vector3, quat: THREE.Quaternion): Promise<void> {
    return new Promise((resolve) => {
      this.away.add(id);
      const ok = this.controller.moveTo(id, pos, 'idle', () => resolve(), undefined, quat);
      if (!ok) {
        this.controller.characterManager.setPositionAndZeroVelocity(id, pos);
        this.controller.characterManager.setOrientation(id, quat);
        resolve();
      }
      setTimeout(resolve, 6000);
    });
  }

  private face(id: number, targetId: number) {
    if (this.isSeated(id) || this.controller.isMoving(id)) return;
    const a = this.controller.getCPUPosition(id), b = this.controller.getCPUPosition(targetId);
    if (!a || !b) return;
    const dx = b.x - a.x, dz = b.z - a.z;
    if (dx * dx + dz * dz < 0.0001) return;
    this.controller.characterManager.setFacing(id, dx, dz);
  }

  /** Per-frame: expressions, tints, listeners facing speaker, camera. */
  public update(dt: number): void {
    const cm = this.controller.characterManager;

    // Smooth tints
    for (const [idStr, tgt] of Object.entries(this.tintTarget)) {
      const id = +idStr;
      const cur = this.tintAmount[id] ?? 0;
      const goal = tgt.amount;
      const next = cur + (goal - cur) * Math.min(1, dt * 2.5);
      if (Math.abs(next - cur) > 0.002 || (goal === 0 && cur !== 0)) {
        this.tintAmount[id] = Math.abs(next) < 0.003 ? 0 : next;
        cm.setEmotionTint(id, tgt.color, this.tintAmount[id]);
      }
    }

    this.enforceTimer -= dt;
    if (this.enforceTimer <= 0) {
      this.enforceTimer = 0.25;
      for (const [idStr, m] of Object.entries(this.moods)) {
        const id = +idStr;
        // Emotion face (the state machine resets faces on transitions).
        const want = EXPRESSION_FOR[m.emotion];
        if (cm.getExpression(id) !== want) cm.setExpression(id, want);

        // Standing listeners turn toward the speaker.
        if (this.speakerId !== null && id !== this.speakerId && STANDING_IDS.includes(id) && !this.away.has(id) && !this.finaleWinner) {
          this.face(id, this.speakerId);
          const st = this.controller.getState(id);
          if (st === 'idle') this.controller.play(id, 'listen');
        }
      }
    }

    // Director cam
    const follow = useSettings.getState().directorCam;
    if (follow && this.speakerId !== null) {
      this.stage.setFollowTarget(this.controller.getCPUPosition(this.speakerId));
    } else {
      this.stage.setFollowTarget(null);
    }
  }
}
