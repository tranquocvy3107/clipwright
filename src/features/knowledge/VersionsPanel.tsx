import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, GitCommitHorizontal, Tag } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { promptDialog } from "@/components/ui/dialogs";
import { Badge, EmptyState, Spinner } from "@/components/ui/primitives";
import { useVcsLog } from "@/hooks/queries";
import { api, errorMessage } from "@/lib/api";
import { currentLocale } from "@/lib/i18n";
import { cn, relativeTime } from "@/lib/utils";

export function VersionsPanel({ onShowDiff }: { onShowDiff: (path: string, rev: string) => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: log, isLoading } = useVcsLog(undefined, 200);
  const [open, setOpen] = React.useState<string | null>(null);

  const tag = async () => {
    const name = await promptDialog({
      title: t("knowledge.tagTitle"),
      description: t("knowledge.tagHint"),
      placeholder: "rules-v1",
      validate: (v) => (/^[\w.-]+$/.test(v) ? null : t("knowledge.tagInvalid")),
    });
    if (!name) return;
    try {
      await api.vcsCreateTag(name, t("knowledge.tagMessage", { name }));
      await qc.invalidateQueries({ queryKey: ["vcs"] });
      toast.success(t("knowledge.tagged", { name }));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  if (isLoading) {
    return (
      <div className="flex justify-center p-8">
        <Spinner />
      </div>
    );
  }
  if (!log?.length) return <EmptyState icon={<GitCommitHorizontal />} title={t("knowledge.noVersions")} />;

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <p className="text-[12px] text-muted">{t("knowledge.versionsCount", { count: log.length })}</p>
        <Button size="xs" onClick={tag}>
          <Tag /> {t("knowledge.tagAction")}
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {log.map((c, i) => (
          <div key={c.id} className="border-b border-border">
            <button
              onClick={() => setOpen(open === c.id ? null : c.id)}
              className="flex w-full items-start gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-surface-2"
            >
              <ChevronRight className={cn("mt-0.5 size-3.5 shrink-0 text-faint transition-transform", open === c.id && "rotate-90")} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12.5px] font-medium">{c.summary}</p>
                <p className="text-[11px] text-faint">
                  {relativeTime(c.time * 1000, currentLocale())} · <span className="font-mono">{c.shortId}</span>
                </p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                {i === 0 && <Badge tone="success">HEAD</Badge>}
                {c.tags.map((tg) => (
                  <Badge key={tg} tone="accent">
                    {tg}
                  </Badge>
                ))}
              </div>
            </button>
            {open === c.id && <CommitFiles id={c.id} onShowDiff={onShowDiff} />}
          </div>
        ))}
      </div>
    </div>
  );
}

function CommitFiles({ id, onShowDiff }: { id: string; onShowDiff: (path: string, rev: string) => void }) {
  const { data, isLoading } = useQuery({ queryKey: ["vcs", "commit", id], queryFn: () => api.vcsCommitDetail(id) });
  if (isLoading) return <Spinner className="mx-auto my-2 block" />;
  return (
    <div className="space-y-0.5 pr-3 pb-2 pl-9">
      {data?.files.map((f) => (
        <button
          key={f.path}
          onClick={() => onShowDiff(f.path, id)}
          className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-[12px] transition-colors hover:bg-surface-2"
        >
          <span className="min-w-0 flex-1 truncate font-mono text-[11.5px]">{f.path}</span>
          {f.additions > 0 && <span className="text-[11px] text-success">+{f.additions}</span>}
          {f.deletions > 0 && <span className="text-[11px] text-danger">−{f.deletions}</span>}
        </button>
      ))}
    </div>
  );
}
