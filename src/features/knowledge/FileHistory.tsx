import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, GitCommitHorizontal, RotateCcw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { confirmDialog } from "@/components/ui/dialogs";
import { Badge, EmptyState, Spinner } from "@/components/ui/primitives";
import { useVcsLog } from "@/hooks/queries";
import { api, errorMessage } from "@/lib/api";
import { currentLocale } from "@/lib/i18n";
import { relativeTime } from "@/lib/utils";

export function FileHistory({ path, onBack, onShowDiff }: { path: string; onBack: () => void; onShowDiff: (rev: string) => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data, isLoading } = useVcsLog(path, 200);

  const restore = async (rev: string, short: string) => {
    if (!(await confirmDialog({ title: t("knowledge.restoreTitle", { id: short }), description: t("knowledge.restoreBody") }))) return;
    try {
      await api.vcsRestoreFile(path, rev);
      await qc.invalidateQueries({ queryKey: ["file", path] });
      await qc.invalidateQueries({ queryKey: ["vcs"] });
      toast.success(t("knowledge.restored"));
      onBack();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-border px-2">
        <Button size="sm" variant="subtle" onClick={onBack}>
          <ArrowLeft /> {t("common.back")}
        </Button>
        <p className="min-w-0 flex-1 truncate text-[13px] font-semibold">
          {t("knowledge.fileHistory")} <span className="font-mono text-[12px] font-normal text-muted">{path}</span>
        </p>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {isLoading && (
          <div className="flex justify-center p-8">
            <Spinner />
          </div>
        )}
        {data?.length === 0 && <EmptyState title={t("knowledge.noHistory")} description={t("knowledge.noHistoryBody")} />}
        <ol className="mx-auto max-w-[760px] px-6 py-4">
          {data?.map((c, i) => (
            <li key={c.id} className="relative flex gap-4 pb-5 pl-1">
              {i < (data?.length ?? 0) - 1 && <span className="absolute top-6 bottom-0 left-[12px] w-px bg-border" />}
              <span className="relative mt-1 flex size-6 shrink-0 items-center justify-center rounded-full border border-border bg-surface">
                <GitCommitHorizontal className="size-3.5 text-muted" />
              </span>
              <div className="min-w-0 flex-1 rounded-xl border border-border bg-surface p-3.5 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold">{c.summary}</p>
                    <p className="mt-0.5 text-[11.5px] text-faint">
                      {c.author} · {relativeTime(c.time * 1000, currentLocale())} · <span className="font-mono">{c.shortId}</span>
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    {c.tags.map((tag) => (
                      <Badge key={tag} tone="accent">
                        {tag}
                      </Badge>
                    ))}
                    {i === 0 && <Badge tone="success">{t("knowledge.latest")}</Badge>}
                  </div>
                </div>
                {c.message !== c.summary && <p className="mt-2 text-[12.5px] whitespace-pre-wrap text-muted">{c.message.split("\n").slice(1).join("\n").trim()}</p>}
                <div className="mt-3 flex gap-2">
                  <Button size="xs" onClick={() => onShowDiff(c.id)}>
                    {t("knowledge.viewChanges")}
                  </Button>
                  {i > 0 && (
                    <Button size="xs" variant="subtle" onClick={() => restore(c.id, c.shortId)}>
                      <RotateCcw /> {t("knowledge.restoreVersion")}
                    </Button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
