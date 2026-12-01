import { create } from "zustand";
import type { Focus } from "@/lib/types";

/** What the user is choosing to learn from one library video, before sending it to the agent. */
export interface FocusDraft {
  areas: string[];
  /** Ids of the highlights from `analysis.json`. */
  picked: string[];
  note: string;
}

/** Adds `value` to `list`, or removes it when it is already there. */
export function toggled(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
}

/** The draft a video starts from: the focus saved with its last learning request. */
export function savedDraft(focus: Focus | null | undefined): FocusDraft {
  return { areas: focus?.areas ?? [], picked: [], note: focus?.note ?? "" };
}

export function draftKey(root: string, id: string) {
  return `${root}\n${id}`;
}

interface FocusDrafts {
  drafts: Record<string, FocusDraft>;
  /** Applies `change` to the latest draft of `key` (or to `base` when there is none yet). */
  update: (key: string, base: FocusDraft, change: (draft: FocusDraft) => FocusDraft) => void;
}

/**
 * Drafts live outside the picker component: a remount (switching the detail tab, leaving the
 * video and coming back) must not drop the ticks, and every tick is applied to the latest
 * draft, so ticks that land before React re-renders cannot overwrite each other.
 */
export const useFocusDrafts = create<FocusDrafts>((set) => ({
  drafts: {},
  update: (key, base, change) => set((s) => ({ drafts: { ...s.drafts, [key]: change(s.drafts[key] ?? base) } })),
}));
