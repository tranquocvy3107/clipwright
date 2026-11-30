import * as React from "react";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { HomeView } from "@/features/home/HomeView";
import { KnowledgeView } from "@/features/knowledge/KnowledgeView";
import { LibraryView } from "@/features/library/LibraryView";
import { SettingsView } from "@/features/settings/SettingsView";
import { StudioView } from "@/features/studio/StudioView";
import { useWorkspaceInfo } from "@/hooks/queries";
import { useApp, type View } from "@/stores/app";
import { CommandPalette } from "./CommandPalette";
import { Rail } from "./Rail";
import { StatusBar } from "./StatusBar";

const VIEW_KEYS: Record<string, View> = { "1": "home", "2": "library", "3": "studio", "4": "knowledge" };

export function AppShell() {
  const view = useApp((s) => s.view);
  useWorkspaceInfo();

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      if (e.key.toLowerCase() === "k") {
        e.preventDefault();
        useApp.getState().setPaletteOpen(true);
      } else if (VIEW_KEYS[e.key]) {
        e.preventDefault();
        useApp.getState().setView(VIEW_KEYS[e.key]);
      } else if (e.key === ",") {
        e.preventDefault();
        useApp.getState().openSettings();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="flex h-full flex-col">
      <div className="flex min-h-0 flex-1">
        <Rail />
        <main className="relative min-w-0 flex-1 overflow-hidden bg-background">
          <ErrorBoundary key={view}>
            {view === "home" && <HomeView />}
            {view === "library" && <LibraryView />}
            {view === "studio" && <StudioView />}
            {view === "knowledge" && <KnowledgeView />}
            {view === "settings" && <SettingsView />}
          </ErrorBoundary>
        </main>
      </div>
      <ErrorBoundary>
        <StatusBar />
      </ErrorBoundary>
      <CommandPalette />
    </div>
  );
}
