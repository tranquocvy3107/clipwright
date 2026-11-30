import { useMutation } from "@tanstack/react-query";
import { ArrowRight, Clock, FolderOpen, FolderPlus, Sparkles } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { Field, Input } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/api";
import { basename } from "@/lib/paths";
import { useApp } from "@/stores/app";

export function Welcome() {
  const { t } = useTranslation();
  const settings = useApp((s) => s.settings);
  const [createOpen, setCreateOpen] = React.useState(false);

  const open = useMutation({
    mutationFn: (path: string) => api.workspaceOpen(path),
    onSuccess: (ws) => {
      useApp.getState().setWorkspace(ws);
      void api.settingsGet().then((s) => useApp.getState().setSettings(s));
      if (ws.created.length > 0) toast.success(t("onboarding.initialized", { count: ws.created.length }));
    },
    onError: (e) => toast.error(t("onboarding.openFailed"), { description: errorMessage(e) }),
  });

  const pickExisting = async () => {
    const folder = await api.pickFolder(t("onboarding.pickExisting"));
    if (folder) open.mutate(folder);
  };

  const recents = settings?.recentWorkspaces ?? [];

  return (
    <div className="relative flex h-full items-center justify-center overflow-auto bg-background p-8">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-70 [background:radial-gradient(60rem_30rem_at_50%_-10%,color-mix(in_oklch,var(--accent)_14%,transparent),transparent_70%)]"
      />
      <div className="relative w-full max-w-[560px]">
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo className="mb-5 size-14 drop-shadow-sm" />
          <h1 className="text-[26px] font-semibold tracking-tight">{t("onboarding.title")}</h1>
          <p className="mt-2 max-w-md text-[13.5px] text-muted">{t("onboarding.subtitle")}</p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <ActionCard
            icon={<FolderPlus />}
            title={t("onboarding.create")}
            description={t("onboarding.createHint")}
            onClick={() => setCreateOpen(true)}
            primary
          />
          <ActionCard
            icon={<FolderOpen />}
            title={t("onboarding.open")}
            description={t("onboarding.openHint")}
            onClick={pickExisting}
          />
        </div>

        {recents.length > 0 && (
          <div className="mt-6 rounded-xl border border-border bg-surface p-1.5 shadow-sm">
            <p className="flex items-center gap-1.5 px-2.5 pt-1.5 pb-1 text-[11px] font-semibold tracking-wide text-faint uppercase">
              <Clock className="size-3" />
              {t("onboarding.recent")}
            </p>
            {recents.map((r) => (
              <button
                key={r}
                onClick={() => open.mutate(r)}
                className="group flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-surface-2"
              >
                <FolderOpen className="size-4 text-muted" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{basename(r)}</span>
                  <span className="block truncate text-[11.5px] text-faint">{r}</span>
                </span>
                <ArrowRight className="size-3.5 text-faint opacity-0 transition-opacity group-hover:opacity-100" />
              </button>
            ))}
          </div>
        )}

        <p className="mt-6 flex items-center justify-center gap-1.5 text-center text-[11.5px] text-faint">
          <Sparkles className="size-3" />
          {t("onboarding.privacy")}
        </p>
      </div>
      <CreateWorkspaceDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={(ws) => useApp.getState().setWorkspace(ws)} />
    </div>
  );
}

function ActionCard({
  icon,
  title,
  description,
  onClick,
  primary,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  onClick: () => void;
  primary?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className="group flex flex-col items-start gap-3 rounded-xl border border-border bg-surface p-4 text-left shadow-sm transition-all hover:-translate-y-px hover:border-border-strong hover:shadow-md"
    >
      <span
        className={
          primary
            ? "flex size-9 items-center justify-center rounded-lg bg-accent text-accent-foreground [&_svg]:size-[18px]"
            : "flex size-9 items-center justify-center rounded-lg bg-surface-3 text-foreground [&_svg]:size-[18px]"
        }
      >
        {icon}
      </span>
      <span>
        <span className="block text-[13.5px] font-semibold">{title}</span>
        <span className="mt-0.5 block text-[12px] leading-relaxed text-muted">{description}</span>
      </span>
    </button>
  );
}

export function CreateWorkspaceDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onCreated: (ws: import("@/lib/types").WorkspaceInfo) => void;
}) {
  const { t } = useTranslation();
  const [parent, setParent] = React.useState("");
  const [name, setName] = React.useState("clipwright-workspace");
  const separator = parent.includes("\\") ? "\\" : "/";
  const target = parent ? `${parent.replace(/[\\/]+$/, "")}${separator}${name.trim()}` : "";

  const create = useMutation({
    mutationFn: () => api.workspaceCreate(target),
    onSuccess: (ws) => {
      onOpenChange(false);
      onCreated(ws);
      void api.settingsGet().then((s) => useApp.getState().setSettings(s));
      toast.success(t("onboarding.created"));
    },
    onError: (e) => toast.error(t("onboarding.createFailed"), { description: errorMessage(e) }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={t("onboarding.createTitle")}
        description={t("onboarding.createDescription")}
        footer={
          <>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button variant="primary" disabled={!parent || !name.trim() || create.isPending} onClick={() => create.mutate()}>
              {t("onboarding.createAction")}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label={t("onboarding.parentFolder")}>
            <div className="flex gap-2">
              <Input value={parent} readOnly placeholder={t("onboarding.parentPlaceholder")} />
              <Button
                onClick={async () => {
                  const folder = await api.pickFolder(t("onboarding.parentFolder"));
                  if (folder) setParent(folder);
                }}
              >
                {t("common.browse")}
              </Button>
            </div>
          </Field>
          <Field label={t("onboarding.workspaceName")} hint={target ? target : undefined}>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}
