import { ArrowRight, BookOpen, CircleCheck, Clapperboard, Film, GitCommitHorizontal, Link2, Plus, Sparkles, TriangleAlert, Upload, Wrench } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Badge, SectionTitle } from "@/components/ui/primitives";
import { libraryActions } from "@/features/library/actions";
import { studioActions } from "@/features/studio/actions";
import { useTools, useVcsLog } from "@/hooks/queries";
import { currentLocale } from "@/lib/i18n";
import { relativeTime } from "@/lib/utils";
import { useApp } from "@/stores/app";

export function HomeView() {
  const { t } = useTranslation();
  const workspace = useApp((s) => s.workspace)!;
  const { data: log } = useVcsLog(undefined, 6);
  const { data: tools } = useTools();
  const stats = workspace.stats;
  const missingRequired = (tools ?? []).filter((x) => x.required && !x.path);
  const craftCount = (tools ?? []).filter((x) => x.group === "craft" && x.path).length;

  const steps = [
    { icon: <Clapperboard />, title: t("home.steps.import"), body: t("home.steps.importBody"), done: stats.library > 0, action: libraryActions.importFiles },
    { icon: <Sparkles />, title: t("home.steps.analyze"), body: t("home.steps.analyzeBody"), done: stats.analyzed > 0, action: () => useApp.getState().openLibraryItem(null) },
    { icon: <BookOpen />, title: t("home.steps.review"), body: t("home.steps.reviewBody"), done: (log?.length ?? 0) > 1, action: () => useApp.getState().openKnowledge(null, "changes") },
    { icon: <Film />, title: t("home.steps.produce"), body: t("home.steps.produceBody"), done: stats.projects > 0, action: studioActions.newProject },
  ];

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1100px] px-8 py-8">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[12px] font-medium text-faint">{t("home.eyebrow")}</p>
            <h1 className="mt-1 text-[24px] font-semibold tracking-tight">{workspace.name}</h1>
            <p className="mt-1 max-w-xl truncate text-[12px] text-muted" title={workspace.root}>
              {workspace.root}
            </p>
          </div>
          <div className="flex gap-2">
            <Button onClick={libraryActions.openUrlDialog}>
              <Link2 /> {t("library.importUrl")}
            </Button>
            <Button onClick={libraryActions.importFiles}>
              <Upload /> {t("library.importFiles")}
            </Button>
            <Button variant="primary" onClick={studioActions.newProject}>
              <Plus /> {t("studio.newProject")}
            </Button>
          </div>
        </header>

        <div className="mt-7 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label={t("home.stats.library")} value={stats.library} sub={t("home.stats.analyzed", { count: stats.analyzed })} onClick={() => useApp.getState().openLibraryItem(null)} />
          <Stat label={t("home.stats.projects")} value={stats.projects} sub={t("home.stats.openStudio")} onClick={() => useApp.getState().setView("studio")} />
          <Stat label={t("home.stats.skills")} value={stats.skills} sub={t("home.stats.docs", { count: stats.docs })} onClick={() => useApp.getState().setView("knowledge")} />
          <Stat
            label={t("home.stats.changes")}
            value={stats.changes}
            highlight={stats.changes > 0}
            sub={stats.changes > 0 ? t("home.stats.changesHint") : t("home.stats.clean")}
            onClick={() => useApp.getState().openKnowledge(null, "changes")}
          />
        </div>

        <div className="mt-8 grid gap-8 lg:grid-cols-[1.35fr_1fr]">
          <section>
            <SectionTitle>{t("home.workflow")}</SectionTitle>
            <ol className="mt-2 space-y-2">
              {steps.map((s, i) => (
                <li key={i}>
                  <button
                    onClick={s.action}
                    className="group flex w-full items-start gap-3.5 rounded-xl border border-border bg-surface p-3.5 text-left shadow-sm transition-colors hover:border-border-strong"
                  >
                    <span className="relative flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-muted [&_svg]:size-[18px]">
                      {s.icon}
                      {s.done && <CircleCheck className="absolute -right-1 -bottom-1 !size-4 rounded-full bg-surface text-success" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 text-[13px] font-semibold">
                        <span className="text-faint tabular">{i + 1}.</span> {s.title}
                      </span>
                      <span className="mt-0.5 block text-[12.5px] leading-relaxed text-muted">{s.body}</span>
                    </span>
                    <ArrowRight className="mt-2.5 size-4 shrink-0 text-faint opacity-0 transition-opacity group-hover:opacity-100" />
                  </button>
                </li>
              ))}
            </ol>
          </section>

          <div className="space-y-8">
            <section>
              <SectionTitle
                action={
                  <Button size="xs" variant="subtle" onClick={() => useApp.getState().openKnowledge(null, "versions")}>
                    {t("common.viewAll")}
                  </Button>
                }
              >
                {t("home.recentVersions")}
              </SectionTitle>
              <div className="mt-2 overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
                {(log ?? []).length === 0 && <p className="p-4 text-[12.5px] text-muted">{t("home.noVersions")}</p>}
                {(log ?? []).map((c) => (
                  <div key={c.id} className="flex items-start gap-3 border-b border-border px-3.5 py-2.5 last:border-b-0">
                    <GitCommitHorizontal className="mt-0.5 size-4 shrink-0 text-faint" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium">{c.summary}</p>
                      <p className="text-[11.5px] text-faint">
                        {relativeTime(c.time * 1000, currentLocale())} · <span className="font-mono">{c.shortId}</span>
                      </p>
                    </div>
                    {c.tags.map((tag) => (
                      <Badge key={tag} tone="accent">
                        {tag}
                      </Badge>
                    ))}
                  </div>
                ))}
              </div>
            </section>

            <section>
              <SectionTitle
                action={
                  <Button size="xs" variant="subtle" onClick={() => useApp.getState().openSettings("tools")}>
                    {t("common.details")}
                  </Button>
                }
              >
                {t("home.tools")}
              </SectionTitle>
              <div className="mt-2 rounded-xl border border-border bg-surface p-3.5 shadow-sm">
                {missingRequired.length > 0 ? (
                  <p className="flex items-start gap-2 text-[12.5px] text-warning">
                    <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                    {t("home.missingTools", { names: missingRequired.map((m) => m.name).join(", ") })}
                  </p>
                ) : (
                  <p className="flex items-center gap-2 text-[12.5px] text-muted">
                    <Wrench className="size-4 text-success" />
                    {t("home.toolsReady", { count: (tools ?? []).filter((x) => x.path).length })}
                  </p>
                )}
                {craftCount > 0 && <p className="mt-1.5 pl-6 text-[12px] text-faint">{t("home.craftReady", { count: craftCount })}</p>}
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  sub,
  onClick,
  highlight,
}: {
  label: string;
  value: number;
  sub?: string;
  onClick: () => void;
  highlight?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className="group rounded-xl border border-border bg-surface p-4 text-left shadow-sm transition-colors hover:border-border-strong"
    >
      <p className="text-[12px] font-medium text-muted">{label}</p>
      <p className={`mt-1.5 text-[26px] leading-none font-semibold tracking-tight tabular ${highlight ? "text-accent-text" : ""}`}>
        {value}
      </p>
      {sub && <p className="mt-2 truncate text-[11.5px] text-faint">{sub}</p>}
    </button>
  );
}
