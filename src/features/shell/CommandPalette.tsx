import { Command } from "cmdk";
import { BookOpen, Clapperboard, FileText, Film, FolderOpen, GitCommitHorizontal, House, Languages, Link2, Monitor, Plus, RefreshCw, Settings, Upload } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Dialog as DialogPrimitive } from "radix-ui";
import { useTree } from "@/hooks/queries";
import { api } from "@/lib/api";
import { setLanguage } from "@/lib/i18n";
import type { TreeNode } from "@/lib/types";
import { useApp } from "@/stores/app";
import { libraryActions } from "@/features/library/actions";
import { studioActions } from "@/features/studio/actions";

function flatten(nodes: TreeNode[] | undefined, out: TreeNode[] = []): TreeNode[] {
  for (const n of nodes ?? []) {
    if (n.isDir) flatten(n.children ?? [], out);
    else out.push(n);
  }
  return out;
}

export function CommandPalette() {
  const { t } = useTranslation();
  const open = useApp((s) => s.paletteOpen);
  const setOpen = useApp((s) => s.setPaletteOpen);
  const settings = useApp((s) => s.settings);
  const { data: skills } = useTree(".claude/skills", "text", open);
  const { data: knowledge } = useTree("knowledge", "text", open);
  const files = React.useMemo(() => [...flatten(skills), ...flatten(knowledge)], [skills, knowledge]);

  const run = (fn: () => void | Promise<unknown>) => {
    setOpen(false);
    void fn();
  };

  const item =
    "flex h-9 cursor-default items-center gap-2.5 rounded-md px-2.5 text-[13px] data-[selected=true]:bg-surface-2 [&_svg]:size-4 [&_svg]:text-muted";

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-overlay data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content className="fixed top-[14vh] left-1/2 z-50 w-[min(600px,calc(100vw-48px))] -translate-x-1/2 overflow-hidden rounded-xl border border-border bg-surface shadow-lg data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95">
          <DialogPrimitive.Title className="sr-only">{t("palette.title")}</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">{t("palette.placeholder")}</DialogPrimitive.Description>
          <Command loop>
            <Command.Input
              autoFocus
              placeholder={t("palette.placeholder")}
              className="h-12 w-full border-b border-border bg-transparent px-4 text-[14px] outline-none placeholder:text-faint"
            />
            <Command.List className="max-h-[52vh] overflow-y-auto p-1.5">
              <Command.Empty className="py-8 text-center text-[13px] text-muted">{t("palette.empty")}</Command.Empty>
              <Command.Group heading={t("palette.navigate")} className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-faint [&_[cmdk-group-heading]]:uppercase">
                <Command.Item className={item} onSelect={() => run(() => useApp.getState().setView("home"))}>
                  <House /> {t("nav.home")}
                </Command.Item>
                <Command.Item className={item} onSelect={() => run(() => useApp.getState().openLibraryItem(null))}>
                  <Clapperboard /> {t("nav.library")}
                </Command.Item>
                <Command.Item className={item} onSelect={() => run(() => useApp.getState().setView("studio"))}>
                  <Film /> {t("nav.studio")}
                </Command.Item>
                <Command.Item className={item} onSelect={() => run(() => useApp.getState().setView("knowledge"))}>
                  <BookOpen /> {t("nav.knowledge")}
                </Command.Item>
                <Command.Item className={item} onSelect={() => run(() => useApp.getState().openSettings())}>
                  <Settings /> {t("nav.settings")}
                </Command.Item>
              </Command.Group>
              <Command.Group heading={t("palette.actions")} className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-faint [&_[cmdk-group-heading]]:uppercase">
                <Command.Item className={item} onSelect={() => run(libraryActions.importFiles)}>
                  <Upload /> {t("library.importFiles")}
                </Command.Item>
                <Command.Item className={item} onSelect={() => run(libraryActions.openUrlDialog)}>
                  <Link2 /> {t("library.importUrl")}
                </Command.Item>
                <Command.Item className={item} onSelect={() => run(studioActions.newProject)}>
                  <Plus /> {t("studio.newProject")}
                </Command.Item>
                <Command.Item className={item} onSelect={() => run(() => useApp.getState().openKnowledge(null, "changes"))}>
                  <GitCommitHorizontal /> {t("knowledge.commitChanges")}
                </Command.Item>
                <Command.Item
                  className={item}
                  onSelect={() =>
                    run(async () => {
                      if (!settings) return;
                      const next = { ...settings, theme: settings.theme === "dark" ? ("light" as const) : ("dark" as const) };
                      useApp.getState().setSettings(next);
                      await api.settingsSet(next);
                    })
                  }
                >
                  <Monitor /> {t("palette.toggleTheme")}
                </Command.Item>
                <Command.Item
                  className={item}
                  onSelect={() =>
                    run(async () => {
                      if (!settings) return;
                      const next = { ...settings, language: settings.language === "vi" ? ("en" as const) : ("vi" as const) };
                      useApp.getState().setSettings(next);
                      setLanguage(next.language);
                      await api.settingsSet(next);
                    })
                  }
                >
                  <Languages /> {t("palette.toggleLanguage")}
                </Command.Item>
                <Command.Item className={item} onSelect={() => run(() => api.reveal(""))}>
                  <FolderOpen /> {t("palette.revealWorkspace")}
                </Command.Item>
                <Command.Item className={item} onSelect={() => run(() => api.toolsRefresh())}>
                  <RefreshCw /> {t("settings.tools.refresh")}
                </Command.Item>
              </Command.Group>
              {files.length > 0 && (
                <Command.Group heading={t("palette.files")} className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-faint [&_[cmdk-group-heading]]:uppercase">
                  {files.map((f) => (
                    <Command.Item key={f.path} value={f.path} className={item} onSelect={() => run(() => useApp.getState().openKnowledge(f.path))}>
                      <FileText />
                      <span className="truncate">{f.path}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
            </Command.List>
          </Command>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
