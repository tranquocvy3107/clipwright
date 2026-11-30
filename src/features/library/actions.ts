import { toast } from "sonner";
import { create } from "zustand";
import { api, errorMessage } from "@/lib/api";
import i18n from "@/lib/i18n";
import { VIDEO_EXTS } from "@/lib/paths";
import { queryClient } from "@/lib/queryClient";
import type { LibraryEntry } from "@/lib/types";
import { useApp } from "@/stores/app";

export const useLibraryUi = create<{
  urlOpen: boolean;
  importing: number;
  setUrlOpen: (v: boolean) => void;
  setImporting: (fn: (n: number) => number) => void;
}>((set) => ({
  urlOpen: false,
  importing: 0,
  setUrlOpen: (urlOpen) => set({ urlOpen }),
  setImporting: (fn) => set((s) => ({ importing: fn(s.importing) })),
}));

export async function importPaths(paths: string[]): Promise<LibraryEntry[]> {
  const videos = paths.filter((p) => VIDEO_EXTS.includes(p.split(".").pop()?.toLowerCase() ?? ""));
  if (videos.length === 0) {
    toast.error(i18n.t("library.noVideos"));
    return [];
  }
  const ui = useLibraryUi.getState();
  ui.setImporting((n) => n + videos.length);
  const id = toast.loading(i18n.t("library.importing", { count: videos.length }));
  try {
    const entries = await api.libraryImportFiles(videos);
    toast.success(i18n.t("library.imported", { count: entries.length }), { id });
    await queryClient.invalidateQueries({ queryKey: ["library"] });
    // Start preparing right away so the agent can watch the video.
    for (const e of entries) void api.libraryPrepare(e.id).catch(() => {});
    return entries;
  } catch (e) {
    toast.error(i18n.t("library.importFailed"), { id, description: errorMessage(e) });
    return [];
  } finally {
    ui.setImporting((n) => n - videos.length);
  }
}

export async function importUrl(url: string): Promise<LibraryEntry | null> {
  const ui = useLibraryUi.getState();
  ui.setImporting((n) => n + 1);
  const id = toast.loading(i18n.t("library.downloading"));
  try {
    const entry = await api.libraryImportUrl(url);
    toast.success(i18n.t("library.imported", { count: 1 }), { id, description: entry.title });
    await queryClient.invalidateQueries({ queryKey: ["library"] });
    void api.libraryPrepare(entry.id).catch(() => {});
    return entry;
  } catch (e) {
    toast.error(i18n.t("library.importFailed"), { id, description: errorMessage(e) });
    return null;
  } finally {
    ui.setImporting((n) => n - 1);
  }
}

export const libraryActions = {
  importFiles: async () => {
    const paths = await api.pickFiles({
      title: i18n.t("library.importFiles"),
      filters: [{ name: "Video", extensions: VIDEO_EXTS }],
      multiple: true,
    });
    if (paths.length === 0) return;
    useApp.getState().openLibraryItem(null);
    await importPaths(paths);
  },
  openUrlDialog: () => {
    useApp.getState().openLibraryItem(null);
    useLibraryUi.getState().setUrlOpen(true);
  },
};
