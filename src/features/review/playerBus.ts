import { create } from "zustand";

/** Lets other panels (frames, transcript, notes) ask the player showing `path` to seek. */
export const usePlayerBus = create<{
  request: { path: string; time: number; nonce: number } | null;
  seek: (path: string, time: number) => void;
}>((set) => ({
  request: null,
  seek: (path, time) => set({ request: { path, time, nonce: Date.now() + Math.random() } }),
}));
