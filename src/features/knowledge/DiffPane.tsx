import { useQuery } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { useTranslation } from "react-i18next";
import { DiffView } from "@/components/editor/DiffView";
import { Button } from "@/components/ui/button";
import { Badge, EmptyState, Spinner } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/api";
import { extOf } from "@/lib/paths";

export interface DiffTarget {
  path: string;
  /** Commit id; undefined = working tree vs last version. */
  rev?: string;
}

export function DiffPane({ target, onOpenFile }: { target: DiffTarget; onOpenFile: (path: string) => void }) {
  const { t } = useTranslation();
  const { data, isLoading, error } = useQuery({
    queryKey: ["vcs", "diff", target.path, target.rev ?? "worktree"],
    queryFn: () => api.vcsFileDiff(target.path, target.rev),
  });

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-border px-3">
        <p className="min-w-0 flex-1 truncate font-mono text-[12px] text-muted">{target.path}</p>
        <Badge tone={target.rev ? "info" : "warning"}>{target.rev ? t("knowledge.diffCommit", { id: target.rev.slice(0, 7) }) : t("knowledge.diffWorking")}</Badge>
        {!target.rev && (
          <Button size="sm" variant="subtle" onClick={() => onOpenFile(target.path)}>
            <FileText /> {t("knowledge.openFile")}
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        {isLoading && (
          <div className="flex h-full items-center justify-center">
            <Spinner />
          </div>
        )}
        {error && <p className="p-4 text-danger">{errorMessage(error)}</p>}
        {data && data.binary && <EmptyState title={t("knowledge.binaryDiff")} />}
        {data && !data.binary && (
          <DiffView oldText={data.old ?? ""} newText={data.new ?? ""} markdown={["md", "markdown"].includes(extOf(target.path))} />
        )}
      </div>
    </div>
  );
}
