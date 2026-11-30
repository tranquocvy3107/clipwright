import { getCurrentWindow } from "@tauri-apps/api/window";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Toaster } from "sonner";
import { DialogHost } from "@/components/ui/dialogs";
import { TooltipProvider } from "@/components/ui/overlay";
import { Spinner } from "@/components/ui/primitives";
import { AppShell } from "@/features/shell/AppShell";
import { Welcome } from "@/features/onboarding/Welcome";
import { useGlobalEvents } from "@/hooks/useGlobalEvents";
import { api, errorMessage } from "@/lib/api";
import { setLanguage } from "@/lib/i18n";
import { applyTheme, isDark } from "@/lib/theme";
import { useApp } from "@/stores/app";

export function App() {
  const { t } = useTranslation();
  const workspace = useApp((s) => s.workspace);
  const settings = useApp((s) => s.settings);
  const [booting, setBooting] = React.useState(true);
  const [bootError, setBootError] = React.useState<string | null>(null);
  const [dark, setDark] = React.useState(isDark());

  useGlobalEvents();

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [s, ws] = await Promise.all([api.settingsGet(), api.workspaceCurrent()]);
        if (cancelled) return;
        useApp.getState().setSettings(s);
        applyTheme(s.theme);
        setLanguage(s.language);
        useApp.getState().setWorkspace(ws);
      } catch (e) {
        setBootError(errorMessage(e));
      } finally {
        if (!cancelled) setBooting(false);
        void getCurrentWindow().show();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Keep the toaster theme in sync with the html class.
  React.useEffect(() => {
    const obs = new MutationObserver(() => setDark(isDark()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);

  React.useEffect(() => {
    if (settings) applyTheme(settings.theme);
  }, [settings?.theme]); // eslint-disable-line react-hooks/exhaustive-deps

  if (booting) {
    return (
      <div className="flex h-full items-center justify-center gap-3 text-muted">
        <Spinner />
        <span>{t("common.loading")}</span>
      </div>
    );
  }

  return (
    <TooltipProvider delayDuration={350} skipDelayDuration={150}>
      {bootError && (
        <div className="border-b border-danger/40 bg-danger/10 px-4 py-2 text-xs text-danger">{bootError}</div>
      )}
      {workspace ? <AppShell /> : <Welcome />}
      <DialogHost />
      <Toaster
        theme={dark ? "dark" : "light"}
        position="bottom-right"
        offset={36}
        toastOptions={{
          className: "!rounded-lg !border !border-border !bg-surface !text-foreground !shadow-lg !text-[13px]",
        }}
      />
    </TooltipProvider>
  );
}
