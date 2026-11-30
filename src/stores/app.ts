import { create } from "zustand";
import type { Settings, WorkspaceInfo } from "@/lib/types";

export type View = "home" | "library" | "studio" | "knowledge" | "settings";
export type KnowledgePanel = "changes" | "versions";
export type SettingsSection = "general" | "workspace" | "agent" | "tools" | "about";

interface AppStore {
  view: View;
  workspace: WorkspaceInfo | null;
  settings: Settings | null;
  libraryItem: string | null;
  studioPath: string | null;
  knowledgePath: string | null;
  knowledgePanel: KnowledgePanel;
  settingsSection: SettingsSection;
  paletteOpen: boolean;
  setView: (view: View) => void;
  setWorkspace: (workspace: WorkspaceInfo | null) => void;
  setSettings: (settings: Settings) => void;
  openLibraryItem: (id: string | null) => void;
  openStudio: (path: string | null) => void;
  openKnowledge: (path: string | null, panel?: KnowledgePanel) => void;
  openSettings: (section?: SettingsSection) => void;
  setPaletteOpen: (open: boolean) => void;
}

export const useApp = create<AppStore>((set) => ({
  view: "home",
  workspace: null,
  settings: null,
  libraryItem: null,
  studioPath: null,
  knowledgePath: null,
  knowledgePanel: "changes",
  settingsSection: "general",
  paletteOpen: false,
  setView: (view) => set({ view }),
  setWorkspace: (workspace) =>
    set((s) =>
      workspace?.root === s.workspace?.root
        ? { workspace }
        : { workspace, libraryItem: null, studioPath: null, knowledgePath: null, view: workspace ? s.view : "home" },
    ),
  setSettings: (settings) => set({ settings }),
  openLibraryItem: (id) => set({ view: "library", libraryItem: id }),
  openStudio: (path) => set({ view: "studio", studioPath: path }),
  openKnowledge: (path, panel) =>
    set((s) => ({ view: "knowledge", knowledgePath: path ?? s.knowledgePath, knowledgePanel: panel ?? s.knowledgePanel })),
  openSettings: (section) => set((s) => ({ view: "settings", settingsSection: section ?? s.settingsSection })),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
}));
