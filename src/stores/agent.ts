import { create } from "zustand";
import { api } from "@/lib/api";
import { emptyThread, reduce, replay, type ThreadView } from "@/features/agent/reducer";

interface AgentStore {
  threads: Record<string, ThreadView>;
  loaded: Record<string, boolean>;
  /**
   * Thread ids whose Claude Code process is currently working, including turns it starts by
   * itself (the backend then sends `clipwright_status: running`). Kept equal to the thread
   * view's `running`, so the chat, its Stop button and the status bar agree.
   */
  busy: Record<string, boolean>;
  load: (threadId: string, force?: boolean) => Promise<void>;
  /** Marks a brand-new thread as loaded so live events are never overwritten by a replay. */
  markNew: (threadId: string) => void;
  apply: (threadId: string, event: unknown) => void;
  setBusy: (threadId: string, busy: boolean) => void;
  forget: (threadId: string) => void;
}

// One replay per thread at a time; events that arrive meanwhile are applied afterwards.
const inflight = new Map<string, Promise<void>>();
const pendingLive = new Map<string, unknown[]>();

export const useAgent = create<AgentStore>((set, get) => ({
  threads: {},
  loaded: {},
  busy: {},
  load: (threadId, force = false) => {
    if (get().loaded[threadId] && !force) return Promise.resolve();
    const running = inflight.get(threadId);
    if (running) return running;
    pendingLive.set(threadId, []);
    const job = api
      .agentThreadEvents(threadId)
      .then((events) => {
        let view = replay(events);
        view = { ...view, running: get().busy[threadId] ?? false };
        // Live events that arrived meanwhile (a turn starting or ending) also update `busy`.
        for (const ev of pendingLive.get(threadId) ?? []) view = reduce(view, ev);
        set((s) => ({
          threads: { ...s.threads, [threadId]: view },
          loaded: { ...s.loaded, [threadId]: true },
          busy: { ...s.busy, [threadId]: view.running },
        }));
      })
      .finally(() => {
        inflight.delete(threadId);
        pendingLive.delete(threadId);
      });
    inflight.set(threadId, job);
    return job;
  },
  markNew: (threadId) =>
    set((s) => ({
      threads: { ...s.threads, [threadId]: s.threads[threadId] ?? emptyThread() },
      loaded: { ...s.loaded, [threadId]: true },
    })),
  apply: (threadId, event) => {
    const buffer = pendingLive.get(threadId);
    if (buffer) {
      buffer.push(event);
      return;
    }
    set((s) => {
      // A thread nobody has opened yet starts from what the backend last reported.
      const current = s.threads[threadId] ?? { ...emptyThread(), running: s.busy[threadId] ?? false };
      const next = reduce(current, event);
      if (next === current) return s;
      return {
        threads: { ...s.threads, [threadId]: next },
        busy: { ...s.busy, [threadId]: next.running },
      };
    });
  },
  setBusy: (threadId, busy) =>
    set((s) => {
      const view = s.threads[threadId];
      return {
        busy: { ...s.busy, [threadId]: busy },
        ...(view && view.running !== busy ? { threads: { ...s.threads, [threadId]: { ...view, running: busy } } } : {}),
      };
    }),
  forget: (threadId) =>
    set((s) => {
      const threads = { ...s.threads };
      const loaded = { ...s.loaded };
      delete threads[threadId];
      delete loaded[threadId];
      return { threads, loaded };
    }),
}));
