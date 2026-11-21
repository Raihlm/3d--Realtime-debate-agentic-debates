import * as THREE from 'three/webgpu';
import { useDebate } from '../store/debateStore';
import { useSettings } from '../store/settingsStore';
import { useView } from '../store/viewStore';
import { CharacterController } from './CharacterController';
import { BUBBLE_Y_OFFSET } from './constants';
import { Engine } from './core/Engine';
import { Stage } from './core/Stage';
import { CharacterManager, CharacterSpec } from './entities/CharacterManager';
import { InputManager } from './input/InputManager';
import { NavMeshManager } from './pathfinding/NavMeshManager';
import { StageDirector } from './StageDirector';
import { ArenaBuilder } from './world/ArenaBuilder';
import { PoiManager } from './world/PoiManager';

/**
 * SceneManager — owns the WebGPU renderer, the arena, characters and the StageDirector.
 * Debate logic never touches Three.js directly; it talks to the StageDirector.
 */
export class SceneManager {
  private engine: Engine;
  private stage: Stage;
  private navMesh = new NavMeshManager();
  private poi = new PoiManager();
  private arena: ArenaBuilder;
  private characters: CharacterManager | null = null;
  private controller: CharacterController | null = null;
  private input: InputManager | null = null;
  public director: StageDirector | null = null;

  private disposed = false;
  private resizeObserver: ResizeObserver;
  private unsubs: (() => void)[] = [];
  public readonly ready: Promise<void>;

  constructor(private container: HTMLElement) {
    this.engine = new Engine(container);
    this.stage = new Stage(this.engine.renderer.domElement);
    this.stage.scene.background = new THREE.Color('#1c1f27');
    this.arena = new ArenaBuilder(this.stage.scene, this.navMesh, this.poi);
    this.resizeObserver = new ResizeObserver(() => this.onResize());
    this.resizeObserver.observe(container);
    this.ready = this.init();
  }

  private async init() {
    if (!(navigator as any).gpu) {
      useView.setState({ webgpuError: 'WebGPU is not available in this browser — the 3D view may fall back to WebGL or fail. Use a recent Chrome or Edge.' });
    }
    await this.engine.init();
    if (this.disposed) return;
    await this.arena.load();

    const roster = useSettings.getState().roster;
    const specs: CharacterSpec[] = roster.map(p => {
      const home = this.arena.layout.home[p.id];
      return {
        index: p.id,
        color: p.color,
        accessory: p.side === 'jury' ? 1 : p.side === 'audience' ? 0 : 2,
        position: home.pos,
        quaternion: home.quat,
      };
    });
    this.characters = new CharacterManager(this.stage.scene, specs);
    this.characters.setPoiManager(this.poi);
    await this.characters.load();
    if (this.disposed) return;

    this.controller = new CharacterController(this.characters, this.navMesh, this.poi);
    this.director = new StageDirector(this.controller, this.arena.layout, this.stage);

    this.input = new InputManager(
      this.engine.renderer.domElement, this.stage.camera,
      () => this.controller!.getCPUPositions(), () => this.controller!.getCount(),
      (idx) => useDebate.setState({ selectedId: idx }),
      (idx) => { if (useView.getState().hoveredId !== idx) useView.setState({ hoveredId: idx }); },
    );

    // Keep the scoreboard screen and tension ring in sync with the debate.
    const pushScreen = () => {
      const d = useDebate.getState(), s = useSettings.getState();
      this.arena.updateScreen({
        topic: d.config?.topic || s.topic || 'Waiting for a motion…', phase: d.phase, round: d.round, totalRounds: d.totalRounds,
        pro: d.scores.pro, con: d.scores.con, tension: d.tension,
      });
      this.arena.setTension(d.tension);
    };
    pushScreen();
    this.unsubs.push(useDebate.subscribe((s, p) => {
      if (s.phase !== p.phase || s.round !== p.round || s.scores !== p.scores || s.tension !== p.tension || s.config !== p.config) pushScreen();
    }));
    this.unsubs.push(useSettings.subscribe((s, p) => { if (s.topic !== p.topic) pushScreen(); }));

    this.engine.renderer.setAnimationLoop(this.animate);
    useView.setState({ sceneReady: true });
  }

  private animate = () => {
    this.engine.timer.update();
    const dt = Math.min(0.1, this.engine.timer.getDelta());
    this.stage.update();
    const c = this.controller;
    if (c) {
      c.update(dt, this.engine.renderer);
      c.syncFromGPU(this.engine.renderer).then((pos) => { if (pos) c.updatePaths(pos); });
      this.director?.update(dt);
    }
    this.arena.update(dt, this.stage.ambient);

    // Project bubble anchors to screen space for the React overlay.
    if (c) {
      const rect = this.container.getBoundingClientRect();
      const prev = useView.getState().screen;
      const next: Record<number, { x: number; y: number }> = {};
      let changed = false;
      for (let i = 0; i < c.getCount(); i++) {
        const p = c.getCPUPosition(i);
        if (!p) continue;
        const seatedDrop = c.getState(i).startsWith('sit') ? -0.3 : 0;
        p.y += BUBBLE_Y_OFFSET + seatedDrop;
        p.project(this.stage.camera);
        const v = { x: (p.x * 0.5 + 0.5) * rect.width, y: (p.y * -0.5 + 0.5) * rect.height };
        next[i] = v;
        const o = prev[i];
        if (!o || Math.abs(o.x - v.x) > 0.5 || Math.abs(o.y - v.y) > 0.5) changed = true;
      }
      if (changed) useView.setState({ screen: next });
    }

    this.engine.render(this.stage.scene, this.stage.camera);
  };

  private onResize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (!w || !h) return;
    this.stage.onResize(w, h);
    this.engine.onResize(w, h);
  }

  public dispose() {
    this.disposed = true;
    this.resizeObserver.disconnect();
    this.unsubs.forEach(u => u());
    this.input?.dispose();
    this.engine.renderer.setAnimationLoop(null);
    this.engine.dispose();
  }
}
