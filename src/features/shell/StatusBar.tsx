import { Bot, FolderOpen, GitBranch, LoaderCircle, TriangleAlert } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Tip } from "@/components/ui/overlay";
import { useTools, useVcsStatus } from "@/hooks/queries";
import { useAgent } from "@/stores/agent";
import { useApp } from "@/stores/app";
import { useJobs } from "@/stores/jobs";

export function StatusBar() {
  const { t } = useTranslation();
  const workspace = useApp((s) => s.workspace);
  const { data: changes } = useVcsStatus();
  const { data: tools } = useTools();
  const busy = useAgent((s) => Object.values(s.busy).filter(Boolean).length);
  // Select the stable map and derive the list; returning a fresh array from the selector loops.
  const jobs = useJobs((s) => s.jobs);
  const running = React.useMemo(() => Object.values(jobs).filter((j) => j.status === "running"), [jobs]);
  const missing = (tools ?? []).filter((x) => x.required && !x.path);

  if (!workspace) return null;
  const item =
    "flex h-full items-center gap-1.5 px-2 text-faint transition-colors hover:bg-surface-2 hover:text-foreground [&_svg]:size-3.5";

  return (
    <footer className="flex h-6 shrink-0 items-center justify-between border-t border-border bg-surface text-[11.5px]">
      <div className="flex h-full items-center">
        <Tip label={workspace.root} side="top">
          <button className={item} onClick={() => useApp.getState().openSettings("workspace")}>
            <FolderOpen />
            <span className="font-medium">{workspace.name}</span>
          </button>
        </Tip>
        <button className={item} onClick={() => useApp.getState().openKnowledge(null, "versions")}>
          <GitBranch />
          <span>{workspace.head?.branch ?? "main"}</span>
          {workspace.head && <span className="font-mono text-[10.5px] opacity-80">{workspace.head.shortId}</span>}
        </button>
        {(changes?.length ?? 0) > 0 && (
          <button className={item} onClick={() => useApp.getState().openKnowledge(null, "changes")}>
            <span className="size-1.5 rounded-full bg-accent" />
            <span>{t("status.changes", { count: changes?.length ?? 0 })}</span>
          </button>
        )}
      </div>
      <div className="flex h-full items-center">
        {running.map((job) => (
          <span key={job.id} className={item}>
            <LoaderCircle className="animate-spin" />
            <span>
              {t(`jobs.steps.${job.step}`, { defaultValue: job.step })} {Math.round(job.progress * 100)}%
            </span>
          </span>
        ))}
        {busy > 0 && (
          <span className={item}>
            <Bot className="text-accent" />
            <span>{t("status.agentsWorking", { count: busy })}</span>
          </span>
        )}
        {missing.length > 0 && (
          <button className={`${item} text-warning`} onClick={() => useApp.getState().openSettings("tools")}>
            <TriangleAlert />
            <span>{t("status.missingTools", { names: missing.map((m) => m.name).join(", ") })}</span>
          </button>
        )}
      </div>
    </footer>
  );
}
