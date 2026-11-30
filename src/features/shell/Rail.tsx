import { BookOpen, Clapperboard, Film, House, Monitor, Moon, Settings, Sun } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Logo } from "@/components/Logo";
import { Tip } from "@/components/ui/overlay";
import { useVcsStatus } from "@/hooks/queries";
import { api } from "@/lib/api";
import type { ThemePref } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useApp, type View } from "@/stores/app";

const NAV: { view: View; icon: React.ReactNode; key: string; shortcut: string }[] = [
  { view: "home", icon: <House />, key: "nav.home", shortcut: "Ctrl 1" },
  { view: "library", icon: <Clapperboard />, key: "nav.library", shortcut: "Ctrl 2" },
  { view: "studio", icon: <Film />, key: "nav.studio", shortcut: "Ctrl 3" },
  { view: "knowledge", icon: <BookOpen />, key: "nav.knowledge", shortcut: "Ctrl 4" },
];

export function Rail() {
  const { t } = useTranslation();
  const view = useApp((s) => s.view);
  const settings = useApp((s) => s.settings);
  const { data: changes } = useVcsStatus();
  const pending = changes?.length ?? 0;

  const cycleTheme = async () => {
    if (!settings) return;
    const order: ThemePref[] = ["system", "light", "dark"];
    const theme = order[(order.indexOf(settings.theme) + 1) % order.length];
    const next = { ...settings, theme };
    useApp.getState().setSettings(next);
    await api.settingsSet(next);
  };
  const themeIcon = settings?.theme === "dark" ? <Moon /> : settings?.theme === "light" ? <Sun /> : <Monitor />;

  return (
    <nav className="flex w-[52px] shrink-0 flex-col items-center gap-1 border-r border-border bg-surface py-2.5">
      <Tip label="Clipwright" side="right">
        <button onClick={() => useApp.getState().setView("home")} className="mb-2 rounded-lg p-1">
          <Logo className="size-7" />
        </button>
      </Tip>
      {NAV.map((item) => (
        <Tip key={item.view} label={t(item.key)} side="right" shortcut={item.shortcut}>
          <button
            onClick={() => useApp.getState().setView(item.view)}
            aria-label={t(item.key)}
            className={cn(
              "relative flex size-9 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-foreground [&_svg]:size-[18px]",
              view === item.view && "bg-surface-2 text-foreground",
            )}
          >
            {view === item.view && <span className="absolute top-2 bottom-2 -left-[9px] w-[3px] rounded-r-full bg-accent" />}
            {item.icon}
            {item.view === "knowledge" && pending > 0 && (
              <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-accent ring-2 ring-surface" />
            )}
          </button>
        </Tip>
      ))}
      <div className="flex-1" />
      <Tip label={t(`settings.theme.${settings?.theme ?? "system"}`)} side="right">
        <button
          onClick={cycleTheme}
          className="flex size-9 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-foreground [&_svg]:size-[17px]"
        >
          {themeIcon}
        </button>
      </Tip>
      <Tip label={t("nav.settings")} side="right" shortcut="Ctrl ,">
        <button
          onClick={() => useApp.getState().openSettings()}
          className={cn(
            "relative flex size-9 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-foreground [&_svg]:size-[18px]",
            view === "settings" && "bg-surface-2 text-foreground",
          )}
        >
          {view === "settings" && <span className="absolute top-2 bottom-2 -left-[9px] w-[3px] rounded-r-full bg-accent" />}
          <Settings />
        </button>
      </Tip>
    </nav>
  );
}
