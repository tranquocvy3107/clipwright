import { useQueryClient } from "@tanstack/react-query";
import { CircleCheck, GitCommitHorizontal, Undo2 } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { confirmDialog } from "@/components/ui/dialogs";
import { Tip } from "@/components/ui/overlay";
import { EmptyState, Spinner, Textarea } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/api";
import type { FileChange } from "@/lib/types";
import { cn } from "@/lib/utils";

const LETTER: Record<string, string> = { added: "A", modified: "M", deleted: "D", conflicted: "!" };
const COLOR: Record<string, string> = { added: "text-success", modified: "text-warning", deleted: "text-danger", conflicted: "text-danger" };

function groupOf(path: string): string {
  if (path === "AGENTS.md" || path === "CLAUDE.md") return "rules";
  if (path.startsWith(".claude/")) return "skills";
  if (path.startsWith("knowledge/")) return "docs";
  if (path.startsWith("library/")) return "library";
  if (path.startsWith("projects/")) return "projects";
  return "other";
}

export function ChangesPanel({
  changes,
  activePath,
  onShowDiff,
}: {
  changes: FileChange[];
  activePath: string | null;
  onShowDiff: (path: string) => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [excluded, setExcluded] = React.useState<Set<string>>(new Set());
  const [message, setMessage] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const selected = changes.filter((c) => !excluded.has(c.path));
  const impactful = selected.some((c) => ["rules", "skills", "docs"].includes(groupOf(c.path)));

  const commit = async () => {
    if (!message.trim() || selected.length === 0) return;
    setBusy(true);
    try {
      const info = await api.vcsCommit(message.trim(), selected.map((c) => c.path));
      toast.success(t("knowledge.committed", { id: info.shortId }), { description: info.summary });
      setMessage("");
      setExcluded(new Set());
      await qc.invalidateQueries({ queryKey: ["vcs"] });
      await qc.invalidateQueries({ queryKey: ["workspace-info"] });
    } catch (e) {
      toast.error(t("knowledge.commitFailed"), { description: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const discard = async (paths: string[]) => {
    if (
      !(await confirmDialog({
        title: t("knowledge.discardTitle", { count: paths.length }),
        description: t("knowledge.discardBody"),
        danger: true,
        confirmLabel: t("knowledge.discard"),
      }))
    )
      return;
    try {
      await api.vcsDiscard(paths);
      await qc.invalidateQueries({ queryKey: ["vcs"] });
      await qc.invalidateQueries({ queryKey: ["file"] });
      await qc.invalidateQueries({ queryKey: ["tree"] });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  if (changes.length === 0) {
    return <EmptyState icon={<CircleCheck />} title={t("knowledge.cleanTitle")} description={t("knowledge.cleanBody")} />;
  }

  const groups = ["rules", "skills", "docs", "library", "projects", "other"]
    .map((g) => ({ g, items: changes.filter((c) => groupOf(c.path) === g) }))
    .filter((x) => x.items.length > 0);

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {groups.map(({ g, items }) => (
          <div key={g} className="mb-3">
            <p className="px-2 pb-1 text-[11px] font-semibold tracking-wide text-faint uppercase">{t(`knowledge.groups.${g}`)}</p>
            {items.map((c) => (
              <div
                key={c.path}
                className={cn(
                  "group flex h-8 items-center gap-2 rounded-md px-2 transition-colors hover:bg-surface-2",
                  activePath === c.path && "bg-accent-soft hover:bg-accent-soft",
                )}
              >
                <input
                  type="checkbox"
                  checked={!excluded.has(c.path)}
                  onChange={(e) =>
                    setExcluded((prev) => {
                      const next = new Set(prev);
                      if (e.target.checked) next.delete(c.path);
                      else next.add(c.path);
                      return next;
                    })
                  }
                  className="size-3.5 accent-[var(--accent)]"
                />
                <button onClick={() => onShowDiff(c.path)} className="min-w-0 flex-1 truncate text-left text-[12.5px]" title={c.path}>
                  <span>{c.path.split("/").pop()}</span>
                  <span className="ml-1.5 text-[11px] text-faint">{c.path.split("/").slice(0, -1).join("/")}</span>
                </button>
                <Tip label={t("knowledge.discard")}>
                  <button onClick={() => discard([c.path])} className="rounded p-1 text-faint opacity-0 transition-opacity group-hover:opacity-100 hover:text-foreground">
                    <Undo2 className="size-3.5" />
                  </button>
                </Tip>
                <span className={cn("w-3 text-center font-mono text-[11px] font-semibold", COLOR[c.status])}>{LETTER[c.status]}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="shrink-0 space-y-2 border-t border-border p-3">
        {impactful && <p className="text-[11.5px] leading-relaxed text-warning">{t("knowledge.commitImpact")}</p>}
        <Textarea
          rows={3}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={t("knowledge.commitPlaceholder")}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void commit();
          }}
        />
        <Button variant="primary" className="w-full" disabled={busy || !message.trim() || selected.length === 0} onClick={commit}>
          {busy ? <Spinner className="size-3.5" /> : <GitCommitHorizontal />}
          {t("knowledge.commitAction", { count: selected.length })}
        </Button>
      </div>
    </div>
  );
}
