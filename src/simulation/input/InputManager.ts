import * as THREE from 'three/webgpu';
import { CHARACTER_Y_OFFSET, PICK_RADIUS } from '../constants';

const DRAG_THRESHOLD_PX = 4;

/** Hover + click picking of characters (sphere test against CPU positions). */
export class InputManager {
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private downX = 0;
  private downY = 0;
  private dragging = false;

  private onDown = (e: PointerEvent) => { if (e.button === 0) { this.downX = e.clientX; this.downY = e.clientY; this.dragging = false; } };
  private onMove = (e: PointerEvent) => {
    this.updatePointer(e);
    if (e.buttons === 1) {
      if ((e.clientX - this.downX) ** 2 + (e.clientY - this.downY) ** 2 > DRAG_THRESHOLD_PX ** 2) this.dragging = true;
      return;
    }
    const idx = this.pick();
    this.canvas.style.cursor = idx !== null ? 'pointer' : 'auto';
    this.onHover(idx);
  };
  private onUp = (e: PointerEvent) => {
    if (e.button !== 0 || this.dragging) return;
    this.updatePointer(e);
    this.onSelect(this.pick());
  };

  constructor(
    private canvas: HTMLElement,
    private camera: THREE.PerspectiveCamera,
    private getPositions: () => Float32Array | null,
    private getCount: () => number,
    private onSelect: (index: number | null) => void,
    private onHover: (index: number | null) => void,
  ) {
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
  }

  private updatePointer(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    this.pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    this.pointer.y = -((e.clientY - r.top) / r.height) * 2 + 1;
  }

  private pick(): number | null {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const pos = this.getPositions();
    if (!pos) return null;
    const ray = this.raycaster.ray;
    let best = Infinity, idx: number | null = null;
    for (let i = 0; i < this.getCount(); i++) {
      const ox = ray.origin.x - pos[i * 4], oy = ray.origin.y - (pos[i * 4 + 1] + CHARACTER_Y_OFFSET), oz = ray.origin.z - pos[i * 4 + 2];
      const hb = ox * ray.direction.x + oy * ray.direction.y + oz * ray.direction.z;
      const c = ox * ox + oy * oy + oz * oz - PICK_RADIUS * PICK_RADIUS;
      const disc = hb * hb - c;
      if (disc < 0) continue;
      const t = -hb - Math.sqrt(disc);
      if (t > 0 && t < best) { best = t; idx = i; }
    }
    return idx;
  }

  public dispose() {
    this.canvas.removeEventListener('pointerdown', this.onDown);
    this.canvas.removeEventListener('pointermove', this.onMove);
    this.canvas.removeEventListener('pointerup', this.onUp);
  }
}
