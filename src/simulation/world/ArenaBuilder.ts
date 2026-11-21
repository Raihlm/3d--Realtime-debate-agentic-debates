import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as THREE from 'three/webgpu';
import { DRACO_LIB_PATH } from '../constants';
import { NavMeshManager } from '../pathfinding/NavMeshManager';
import { PoiManager } from './PoiManager';

export interface Spot { pos: THREE.Vector3; quat: THREE.Quaternion }

export interface ArenaLayout {
  /** Where each agent rests between turns. */
  home: Record<number, Spot & { seated: boolean; poiId?: string }>;
  /** Where seated agents stand up to speak. */
  standSpot: Record<number, Spot>;
  lectern: Spot;
  center: THREE.Vector3;
}

export interface ScreenInfo {
  topic: string;
  phase: string;
  round: number;
  totalRounds: number;
  pro: number;
  con: number;
  tension: number;
}

const yawQuat = (yaw: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
/** Yaw so that local +Z faces direction (dx, dz). */
const yawToward = (dx: number, dz: number) => Math.atan2(dx, dz);

const PRO_COLOR = new THREE.Color('#3b6fd8');
const CON_COLOR = new THREE.Color('#e0662f');
const CALM = new THREE.Color('#38c3b0');
const HOT = new THREE.Color('#ff2d2d');

/**
 * Builds the debate hall:
 *  - floor & furniture cloned from office.glb (same art style, correct seat heights)
 *  - team tables west/east, jury bench north, lectern center, audience gallery south
 *  - grid navmesh with holes under furniture
 *  - tension ring + scoreboard screen
 */
export class ArenaBuilder {
  public layout!: ArenaLayout;
  private group = new THREE.Group();
  private ring!: THREE.Mesh;
  private ringMat!: THREE.MeshBasicNodeMaterial;
  private screenCanvas = document.createElement('canvas');
  private screenTex!: THREE.CanvasTexture;
  private teamStripes: THREE.Mesh[] = [];
  private time = 0;
  private tension = 0;
  private obstacles: { minX: number; maxX: number; minZ: number; maxZ: number }[] = [];

  constructor(private scene: THREE.Scene, private navMesh: NavMeshManager, private poi: PoiManager) {}

  public async load(): Promise<void> {
    const loader = new GLTFLoader();
    const draco = new DRACOLoader();
    draco.setDecoderPath(DRACO_LIB_PATH);
    loader.setDRACOLoader(draco);
    const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}models/office.glb`);

    const lib: Record<string, THREE.Mesh> = {};
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const old = m.material as THREE.MeshStandardMaterial;
      const isColored = m.name.toLowerCase().startsWith('colored');
      m.material = new THREE.MeshStandardNodeMaterial({
        color: isColored ? new THREE.Color('#7a5cff') : old.color,
        map: old.map,
        roughness: 1,
        metalness: 0.35,
      });
      m.castShadow = true;
      m.receiveShadow = true;
      lib[m.name] = m;
    });

    const place = (name: string, x: number, z: number, rotY: number, y = 0, scale = 1, obstacle?: [number, number]) => {
      const src = lib[name];
      if (!src) return null;
      const m = src.clone();
      m.position.set(x, y, z);
      m.quaternion.copy(yawQuat(rotY));
      m.scale.setScalar(scale * (src.scale.x || 1));
      this.group.add(m);
      if (obstacle) this.addObstacle(x, z, obstacle[0], obstacle[1]);
      return m;
    };

    // Floor + border
    if (lib['static-floor']) { const f = lib['static-floor'].clone(); this.group.add(f); }
    if (lib['colored-border']) { const b = lib['colored-border'].clone(); this.group.add(b); }

    const home: ArenaLayout['home'] = {};
    const standSpot: ArenaLayout['standSpot'] = {};

    // ── Jury bench (north) ───────────────────────────────────
    const juryPos = new THREE.Vector3(0, 0, -3.35);
    home[0] = { pos: juryPos, quat: yawQuat(0), seated: false };
    place('static-counter', 0, -2.8, 0, 0, 1, [1.05, 0.35]);
    place('static-laptop', 0.55, -2.82, 0, 0.55, 1);
    place('static-flexo', -0.6, -2.8, 0, 0.55, 1);

    // ── Team tables ──────────────────────────────────────────
    const teamZ = [-1.35, 0.05, 1.45];
    const teamSide = (ids: number[], sideX: number) => {
      const facingX = -Math.sign(sideX);
      ids.forEach((id, k) => {
        const z = teamZ[k];
        // lean slightly toward the arena center
        const yaw = yawToward(facingX, -z * 0.12);
        const pos = new THREE.Vector3(sideX, 0, z);
        home[id] = { pos, quat: yawQuat(yaw), seated: false };
        const deskX = sideX + facingX * 0.68;
        place('static-work-desk.001', deskX, z, yaw + Math.PI, 0, 1, [0.42, 0.72]);
        place('static-laptop', deskX + facingX * 0.05, z + 0.25, yaw, 0.51, 0.9);
      });
      // team color stripe on the floor
      const stripe = new THREE.Mesh(
        new THREE.PlaneGeometry(1.7, 4.6),
        new THREE.MeshBasicNodeMaterial({ color: sideX < 0 ? PRO_COLOR : CON_COLOR, transparent: true, opacity: 0.18 }),
      );
      stripe.rotation.x = -Math.PI / 2;
      stripe.position.set(sideX + facingX * 0.35, 0.011, 0.05);
      this.group.add(stripe);
      this.teamStripes.push(stripe);
    };
    teamSide([1, 2, 3], -3.45);
    teamSide([4, 5, 6], 3.45);

    // ── Lectern (center) ─────────────────────────────────────
    const lecternSpot: Spot = { pos: new THREE.Vector3(0, 0, 0.2), quat: yawQuat(0) };
    this.buildLectern(0, 0.72);

    // ── Audience gallery (south) ─────────────────────────────
    const audSeats: [number, number, number][] = [[7, -0.9, 3.45], [8, 0.9, 3.45]];
    for (const [id, x, z] of audSeats) {
      const sitYaw = Math.PI; // facing north
      place('static-chair', x, z, sitYaw + Math.PI);
      const poiId = `seat-${id}`;
      const pos = new THREE.Vector3(x, 0.0025, z);
      const quat = yawQuat(sitYaw);
      this.poi.addPoi({ id: poiId, position: pos, quaternion: quat, arrivalState: 'sit_idle', occupiedBy: null });
      home[id] = { pos, quat, seated: true, poiId };
      standSpot[id] = { pos: new THREE.Vector3(x, 0, z - 0.6), quat: yawQuat(sitYaw) };
    }
    // empty gallery chairs for atmosphere
    for (const [x, z] of [[-2.5, 3.45], [2.5, 3.45], [-1.7, 4.3], [0, 4.3], [1.7, 4.3]] as [number, number][]) {
      place('static-chair', x, z, 0, 0, 1, [0.28, 0.28]);
    }

    // ── Decor ────────────────────────────────────────────────
    for (const [x, z] of [[-4.4, -4.4], [4.4, -4.4], [-4.4, 4.4], [4.4, 4.4]] as [number, number][]) {
      place('static-plant.001', x, z, Math.random() * Math.PI * 2, 0, 1.2, [0.3, 0.3]);
    }

    this.buildScreen();
    this.buildRing();
    this.scene.add(this.group);

    this.layout = { home, standSpot, lectern: lecternSpot, center: new THREE.Vector3(0, 0, -0.2) };
    this.buildNavMesh();
  }

  // ── Builders ───────────────────────────────────────────────

  private addObstacle(x: number, z: number, hx: number, hz: number) {
    this.obstacles.push({ minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz });
  }

  private buildLectern(x: number, z: number) {
    const mat = new THREE.MeshStandardNodeMaterial({ color: new THREE.Color('#e9e4da'), roughness: 1, metalness: 0.2 });
    const accent = new THREE.MeshStandardNodeMaterial({ color: new THREE.Color('#7a5cff'), roughness: 0.8, metalness: 0.3 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.95, 0.38), mat);
    body.position.set(x, 0.475, z);
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.05, 0.48), accent);
    top.position.set(x, 0.97, z);
    top.rotation.x = -0.18;
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.12, 0.39), accent);
    band.position.set(x, 0.72, z);
    for (const m of [body, top, band]) { m.castShadow = true; m.receiveShadow = true; this.group.add(m); }
    this.addObstacle(x, z, 0.36, 0.25);
  }

  private buildScreen() {
    this.screenCanvas.width = 1024;
    this.screenCanvas.height = 448;
    this.screenTex = new THREE.CanvasTexture(this.screenCanvas);
    this.screenTex.colorSpace = THREE.SRGBColorSpace;
    const frameMat = new THREE.MeshStandardNodeMaterial({ color: new THREE.Color('#2a2d35'), roughness: 0.7, metalness: 0.4 });
    const frame = new THREE.Mesh(new THREE.BoxGeometry(3.5, 1.6, 0.08), frameMat);
    frame.position.set(0, 1.95, -4.35);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(3.36, 1.47), new THREE.MeshBasicNodeMaterial({ map: this.screenTex }));
    screen.position.set(0, 1.95, -4.305);
    for (const x of [-1.5, 1.5]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.2, 0.08), frameMat);
      post.position.set(x, 0.6, -4.35);
      post.castShadow = true;
      this.group.add(post);
      this.addObstacle(x, -4.35, 0.12, 0.12);
    }
    frame.castShadow = true;
    this.group.add(frame, screen);
    this.updateScreen({ topic: 'Waiting for a motion…', phase: 'Setup', round: 0, totalRounds: 0, pro: 0, con: 0, tension: 0 });
  }

  private buildRing() {
    this.ringMat = new THREE.MeshBasicNodeMaterial({ color: CALM.clone(), transparent: true, opacity: 0.55 });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(1.55, 1.7, 96), this.ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.set(0, 0.012, -0.2);
    this.group.add(this.ring);
  }

  /** Grid navmesh over the floor, with holes under furniture. */
  private buildNavMesh() {
    const half = 4.6, cell = 0.2, n = Math.round((half * 2) / cell), margin = 0.12;
    const blocked = (cx: number, cz: number) => this.obstacles.some(o =>
      cx > o.minX - margin && cx < o.maxX + margin && cz > o.minZ - margin && cz < o.maxZ + margin);

    const vIndex = new Map<number, number>();
    const verts: number[] = [];
    const idx: number[] = [];
    const v = (i: number, j: number) => {
      const k = i * (n + 1) + j;
      let r = vIndex.get(k);
      if (r === undefined) {
        r = verts.length / 3;
        verts.push(-half + i * cell, 0.01, -half + j * cell);
        vIndex.set(k, r);
      }
      return r;
    };
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const cx = -half + (i + 0.5) * cell, cz = -half + (j + 0.5) * cell;
        if (blocked(cx, cz)) continue;
        const a = v(i, j), b = v(i, j + 1), c = v(i + 1, j + 1), d = v(i + 1, j);
        idx.push(a, b, c, a, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setIndex(idx);
    this.navMesh.loadFromGeometry(geo);
  }

  // ── Runtime updates ────────────────────────────────────────

  public setTension(t: number) { this.tension = t; }

  public update(dt: number, ambient?: THREE.AmbientLight) {
    this.time += dt;
    const k = Math.max(0, Math.min(1, this.tension / 100));
    const pulseSpeed = 1.2 + k * 7;
    const pulse = 0.5 + 0.5 * Math.sin(this.time * pulseSpeed);
    this.ringMat.color.copy(CALM).lerp(HOT, k);
    this.ringMat.opacity = 0.35 + k * 0.35 + pulse * (0.1 + k * 0.25);
    const s = 1 + pulse * 0.02 * (1 + k * 3);
    this.ring.scale.set(s, s, 1);
    if (ambient) ambient.color.setRGB(1, 1 - k * 0.12, 1 - k * 0.16);
  }

  public updateScreen(info: ScreenInfo) {
    const c = this.screenCanvas.getContext('2d')!;
    const W = c.canvas.width, H = c.canvas.height;
    const grd = c.createLinearGradient(0, 0, W, H);
    grd.addColorStop(0, '#141826');
    grd.addColorStop(1, '#221a33');
    c.fillStyle = grd;
    c.fillRect(0, 0, W, H);

    c.fillStyle = '#9d8cff';
    c.font = '600 26px Inter, system-ui, sans-serif';
    c.textAlign = 'center';
    const phase = info.round > 0 ? `${info.phase.toUpperCase()} · ROUND ${info.round}/${info.totalRounds}` : info.phase.toUpperCase();
    c.fillText(phase, W / 2, 50);

    // Topic (wrapped, max 2 lines)
    c.fillStyle = '#ffffff';
    c.font = '800 40px Inter, system-ui, sans-serif';
    const lines = wrap(c, `"${info.topic}"`, W - 80).slice(0, 2);
    lines.forEach((l, i) => c.fillText(l, W / 2, 112 + i * 48));

    // Scores
    const y = 300;
    c.font = '800 88px Inter, system-ui, sans-serif';
    c.fillStyle = '#5b8cff';
    c.fillText(String(info.pro), W * 0.25, y);
    c.fillStyle = '#ff8a4c';
    c.fillText(String(info.con), W * 0.75, y);
    c.font = '700 24px Inter, system-ui, sans-serif';
    c.fillStyle = '#c9cde0';
    c.fillText('TEAM PRO', W * 0.25, y + 40);
    c.fillText('TEAM CON', W * 0.75, y + 40);
    c.fillText('TENSION', W / 2, y - 60);

    // Tension bar
    const bw = 260, bx = W / 2 - bw / 2, by = y - 40;
    c.fillStyle = '#2d3245';
    c.fillRect(bx, by, bw, 22);
    const k = Math.max(0, Math.min(1, info.tension / 100));
    const col = CALM.clone().lerp(HOT, k);
    c.fillStyle = `#${col.getHexString()}`;
    c.fillRect(bx, by, bw * k, 22);
    c.fillStyle = '#ffffff';
    c.font = '800 34px Inter, system-ui, sans-serif';
    c.fillText(`${Math.round(info.tension)}`, W / 2, by + 64);

    this.screenTex.needsUpdate = true;
  }
}

function wrap(c: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(/\s+/);
  const out: string[] = [];
  let line = '';
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (c.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t;
  }
  if (line) out.push(line);
  if (out.length > 2) out[1] = out[1].replace(/\s*\S*$/, '') + '…"';
  return out;
}
