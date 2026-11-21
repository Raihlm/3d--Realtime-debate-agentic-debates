import type * as THREE from 'three/webgpu';

// ── Animation / physics ───────────────────────────────────────

export enum AnimationName {
  IDLE = 'Idle',
  WALK = 'Walk',
  TALK = 'Talk',
  LISTEN = 'Listen',
  SIT_DOWN = 'Sit',      // one-shot sit-down entry animation
  SIT_IDLE = 'Sit_Idle', // loop: seated idle
  SIT_WORK = 'Sit_Work', // loop: seated working
  LOOK_AROUND = 'LookAround',
  HAPPY = 'Happy',
  SAD = 'Sad',
  PICK = 'Pick',
  WAVE = 'Wave'
}

/** Stored as a float in the GPU agent buffer (.w component). */
export enum AgentBehavior {
  IDLE = 0,
  GOTO = 1,
  SEATED = 2,
}

// ── Character State Machine ───────────────────────────────────

export type CharacterStateKey =
  | 'idle'
  | 'walk'
  | 'talk'
  | 'angry_talk'   // talk loop with angry face
  | 'nervous_talk' // talk loop with nervous face
  | 'listen'
  | 'sit_down'
  | 'sit_idle'
  | 'sit_work'
  | 'look_around'
  | 'happy'
  | 'happy_loop'
  | 'sad'
  | 'sad_loop'
  | 'embarrassed'  // one-shot sad with embarrassed face
  | 'pick'
  | 'wave'
  | 'wave_loop';

export interface CharacterStateDef {
  animation: AnimationName;
  expression?: ExpressionKey;
  loop: boolean;
  durationOverride?: number;
  nextState?: CharacterStateKey;
  interruptible: boolean;
}

// ── POI System ────────────────────────────────────────────────

export interface PoiDef {
  id: string;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  arrivalState: CharacterStateKey;
  occupiedBy: number | null;
  label?: string;
}

// ── Driver interfaces ─────────────────────────────────────────

export interface ICharacterDriver {
  setPhysicsMode(index: number, mode: AgentBehavior): void;
  setAnimation(index: number, name: AnimationName, loop?: boolean): void;
  setExpression(index: number, key: ExpressionKey): void;
  setSpeaking(index: number, isSpeaking: boolean): void;
  getAgentState(index: number): AgentBehavior;
  getAnimationDuration(name: AnimationName): number;
  getCPUPositions(): Float32Array | null;
}

// ── Expressions ───────────────────────────────────────────────

export type ExpressionKey =
  | 'idle' | 'listening' | 'neutral' | 'surprised' | 'happy' | 'sick' | 'wink' | 'doubtful' | 'sad'
  // debate emotions
  | 'calm' | 'confident' | 'smug' | 'amused' | 'nervous' | 'defensive' | 'frustrated' | 'angry' | 'embarrassed';

export interface AtlasCoords {
  col: number;
  row: number;
}
