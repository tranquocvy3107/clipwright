import { useQueryClient } from "@tanstack/react-query";
import { listen } from "@tauri-apps/api/event";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { api } from "@/lib/api";
import type { JobInfo } from "@/lib/types";
import { useAgent } from "@/stores/agent";
import { useApp } from "@/stores/app";
import { useJobs } from "@/stores/jobs";

/** Wires backend events (agent stream, jobs, file changes) into stores and query caches. */
export function useGlobalEvents() {
  const qc = useQueryClient();
  const { t } = useTranslation();
  const tRef = React.useRef(t);
  tRef.current = t;

  React.useEffect(() => {
    let disposed = false;
    const unlisten: Array<() => void> = [];
    let pending = new Set<string>();
    let gitChanged = false;
    let timer: number | undefined;

    const flush = () => {
      const paths = [...pending];
      pending = new Set();
      void qc.invalidateQueries({ queryKey: ["tree"] });
      void qc.invalidateQueries({ queryKey: ["vcs"] });
      void qc.invalidateQueries({ queryKey: ["workspace-info"] });
      if (paths.some((p) => p.startsWith("library/"))) void qc.invalidateQueries({ queryKey: ["library"] });
      for (const p of paths) void qc.invalidateQueries({ queryKey: ["file", p] });
      if (gitChanged) void qc.invalidateQueries({ queryKey: ["vcs"] });
      gitChanged = false;
    };

    const add = (p: Promise<() => void>) =>
      p.then((u) => {
        if (disposed) u();
        else unlisten.push(u);
      });

    void add(
      listen<{ threadId: string; event: unknown }>("agent://event", (e) => {
        useAgent.getState().apply(e.payload.threadId, e.payload.event);
      }),
    );

    void add(
      listen<JobInfo>("job://update", (e) => {
        const job = e.payload;
        const prev = useJobs.getState().jobs[job.id];
        useJobs.getState().upsert(job);
        if (job.status !== "running" && prev?.status === "running") {
          void qc.invalidateQueries({ queryKey: ["library"] });
          void qc.invalidateQueries({ queryKey: ["manifest", job.subject] });
          if (job.status === "error") toast.error(tRef.current("jobs.failed"), { description: job.error ?? undefined });
        }
      }),
    );

    void add(
      listen<{ paths: string[]; git: boolean }>("workspace://changed", (e) => {
        e.payload.paths.forEach((p) => pending.add(p));
        gitChanged ||= e.payload.git;
        window.clearTimeout(timer);
        timer = window.setTimeout(flush, 250);
      }),
    );

    void api.jobsList().then((jobs) => useJobs.getState().setAll(jobs)).catch(() => {});
    void api
      .agentStatus()
      .then((list) => list.forEach((s) => useAgent.getState().setBusy(s.threadId, s.busy)))
      .catch(() => {});

    return () => {
      disposed = true;
      window.clearTimeout(timer);
      unlisten.forEach((u) => u());
    };
  }, [qc]);

  // Refresh workspace stats in the store whenever workspace-info queries refetch.
  const workspace = useApp((s) => s.workspace);
  React.useEffect(() => {
    if (!workspace) return;
    const id = window.setInterval(() => {
      void qc.invalidateQueries({ queryKey: ["vcs"] });
    }, 60_000);
    return () => window.clearInterval(id);
  }, [workspace, qc]);
}
