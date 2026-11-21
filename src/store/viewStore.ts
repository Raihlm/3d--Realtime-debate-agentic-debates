import { create } from 'zustand';

/** High-frequency view data (screen projections), kept separate from debate state. */
interface ViewState {
  screen: Record<number, { x: number; y: number }>;
  hoveredId: number | null;
  sceneReady: boolean;
  webgpuError: string | null;
}

export const useView = create<ViewState>()(() => ({
  screen: {},
  hoveredId: null,
  sceneReady: false,
  webgpuError: null,
}));
