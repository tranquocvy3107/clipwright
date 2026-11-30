import { useQuery } from "@tanstack/react-query";
import * as React from "react";
import { create } from "zustand";
import { api } from "@/lib/api";
import { queryClient } from "@/lib/queryClient";
import type { ImageInput, ThreadMeta } from "@/lib/types";
import { useAgent } from "@/stores/agent";
import { useApp } from "@/stores/app";

/** Which thread is selected for each subject (workspace-relative path; "" = workspace). */
const useSelection = create<{ selected: Record<string, string | null>; select: (subject: string, id: string | null) => void }>(
  (set) => ({
    selected: {},
    select: (subject, id) => set((s) => ({ selected: { ...s.selected, [subject]: id } })),
  }),
);

export function threadsKey(subject: string) {
  return ["threads", useApp.getState().workspace?.root, subject];
}

export function useSubjectThreads(subject: string) {
  const root = useApp((s) => s.workspace?.root);
  const query = useQuery({
    queryKey: ["threads", root, subject],
    queryFn: () => api.agentThreads(subject),
    enabled: Boolean(root),
  });
  const selected = useSelection((s) => s.selected[subject]);
  const threads = query.data ?? [];
  const current: ThreadMeta | undefined =
    (selected ? threads.find((t) => t.id === selected) : undefined) ?? (selected === null ? undefined : threads[0]);

  React.useEffect(() => {
    if (current) void useAgent.getState().load(current.id);
  }, [current?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    threads,
    current,
    isLoading: query.isLoading,
    select: (id: string | null) => useSelection.getState().select(subject, id),
  };
}

async function ensureThread(subject: string, title?: string): Promise<string> {
  const selected = useSelection.getState().selected[subject];
  if (selected) return selected;
  const threads = await queryClient.fetchQuery({
    queryKey: threadsKey(subject),
    queryFn: () => api.agentThreads(subject),
  });
  if (selected !== null && threads[0]) {
    useSelection.getState().select(subject, threads[0].id);
    return threads[0].id;
  }
  const meta = await api.agentThreadCreate(subject, title);
  useAgent.getState().markNew(meta.id);
  useSelection.getState().select(subject, meta.id);
  await queryClient.invalidateQueries({ queryKey: ["threads"] });
  return meta.id;
}

/** Sends a message to the active thread of a subject, creating one if needed. */
export async function sendToSubject(subject: string, text: string, images: ImageInput[] = [], title?: string) {
  const threadId = await ensureThread(subject, title);
  await useAgent.getState().load(threadId);
  useAgent.getState().setBusy(threadId, true);
  await api.agentSend(threadId, text, images);
  void queryClient.invalidateQueries({ queryKey: ["threads"] });
  return threadId;
}

/** Starts a fresh thread for the subject on the next send. */
export function startNewThread(subject: string) {
  useSelection.getState().select(subject, null);
}
