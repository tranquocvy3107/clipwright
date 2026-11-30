import { useQueryClient } from "@tanstack/react-query";
import { Columns2, Eye, FolderOpen, History, Pencil, RotateCcw, Save, TriangleAlert } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { MarkdownView } from "@/components/editor/MarkdownView";
import { TextEditor } from "@/components/editor/MarkdownEditor";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/overlay";
import { Badge, Segmented, Spinner } from "@/components/ui/primitives";
import { useFileText } from "@/hooks/queries";
import { api, errorMessage } from "@/lib/api";
import { extOf } from "@/lib/paths";
import { cn } from "@/lib/utils";

type Mode = "edit" | "split" | "preview";

/** Text file editor with save, external-change detection and markdown preview. */
export function FileEditor({
  path,
  changeStatus,
  impact = false,
  onShowHistory,
  onShowDiff,
  extraActions,
}: {
  path: string;
  changeStatus?: string;
  impact?: boolean;
  onShowHistory?: () => void;
  onShowDiff?: () => void;
  extraActions?: React.ReactNode;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data, isLoading, error } = useFileText(path);
  const [draft, setDraft] = React.useState<string | null>(null);
  const [base, setBase] = React.useState<string | null>(null);
  const [mode, setMode] = React.useState<Mode>("edit");
  const [saving, setSaving] = React.useState(false);
  const markdown = ["md", "markdown"].includes(extOf(path));
  const language = markdown ? "markdown" : extOf(path) === "json" ? "json" : "plain";

  // Reset when switching files.
  React.useEffect(() => {
    setDraft(null);
    setBase(null);
  }, [path]);

  React.useEffect(() => {
    if (data === undefined) return;
    // Follow the file on disk unless the user has unsaved edits (then a banner offers a reload).
    if (draft === null || draft === base) {
      setDraft(data);
      setBase(data);
    }
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = draft !== null && base !== null && draft !== base;
  const externalChange = dirty && data !== undefined && data !== base;

  const save = React.useCallback(async () => {
    if (draft === null || !dirty) return;
    setSaving(true);
    try {
      await api.writeText(path, draft);
      setBase(draft);
      await qc.invalidateQueries({ queryKey: ["file", path] });
      await qc.invalidateQueries({ queryKey: ["vcs"] });
    } catch (e) {
      toast.error(t("editor.saveFailed"), { description: errorMessage(e) });
    } finally {
      setSaving(false);
    }
  }, [draft, dirty, path, qc, t]);

  if (isLoading || draft === null) {
    return (
      <div className="flex h-full items-center justify-center text-muted">
        {error ? <span className="text-danger">{errorMessage(error)}</span> : <Spinner />}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-border px-3">
        <p className="min-w-0 flex-1 truncate font-mono text-[12px] text-muted" title={path}>
          {path}
        </p>
        {dirty && <Badge tone="warning">{t("editor.unsaved")}</Badge>}
        {!dirty && changeStatus && (
          <Badge tone={changeStatus === "added" ? "success" : "warning"}>{t(`knowledge.status.${changeStatus}`)}</Badge>
        )}
        {markdown && (
          <Segmented<Mode>
            size="sm"
            value={mode}
            onChange={setMode}
            options={[
              { value: "edit", label: <Pencil />, title: t("editor.edit") },
              { value: "split", label: <Columns2 />, title: t("editor.split") },
              { value: "preview", label: <Eye />, title: t("editor.preview") },
            ]}
          />
        )}
        {extraActions}
        {onShowDiff && changeStatus && (
          <Button size="sm" variant="subtle" onClick={onShowDiff}>
            {t("knowledge.viewDiff")}
          </Button>
        )}
        {onShowHistory && (
          <Tip label={t("knowledge.fileHistory")}>
            <Button size="icon-sm" variant="subtle" onClick={onShowHistory}>
              <History />
            </Button>
          </Tip>
        )}
        <Tip label={t("common.reveal")}>
          <Button size="icon-sm" variant="subtle" onClick={() => api.reveal(path)}>
            <FolderOpen />
          </Button>
        </Tip>
        <Tip label={t("common.save")} shortcut="Ctrl S">
          <Button size="sm" variant={dirty ? "primary" : "secondary"} disabled={!dirty || saving} onClick={save}>
            {saving ? <Spinner className="size-3.5" /> : <Save />} {t("common.save")}
          </Button>
        </Tip>
      </div>
      {impact && (
        <div className="flex shrink-0 items-center gap-2 border-b border-warning/25 bg-warning/8 px-3 py-1.5 text-[12px] text-warning">
          <TriangleAlert className="size-3.5 shrink-0" />
          {t("knowledge.impactWarning")}
        </div>
      )}
      {externalChange && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-info/25 bg-info/8 px-3 py-1.5 text-[12px] text-info">
          <span>{t("editor.changedOnDisk")}</span>
          <Button
            size="xs"
            variant="secondary"
            onClick={() => {
              setDraft(data ?? "");
              setBase(data ?? "");
            }}
          >
            <RotateCcw /> {t("editor.reload")}
          </Button>
        </div>
      )}
      <div className={cn("min-h-0 flex-1", mode === "split" && "grid grid-cols-2 divide-x divide-border")}>
        {(mode === "edit" || mode === "split" || !markdown) && (
          <div className="h-full min-h-0 overflow-hidden">
            <TextEditor value={draft} onChange={setDraft} onSave={save} language={language} />
          </div>
        )}
        {markdown && (mode === "preview" || mode === "split") && (
          <div className="h-full overflow-y-auto px-8 py-6">
            <MarkdownView source={draft.replace(/^---\n[\s\S]*?\n---\n/, "")} className="mx-auto max-w-[760px]" />
          </div>
        )}
      </div>
    </div>
  );
}
