import { useMutation, useQueryClient } from "@tanstack/react-query";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { Clapperboard, FolderOpen, Link2, MoreHorizontal, RefreshCw, Search, Trash2, Upload } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { confirmDialog } from "@/components/ui/dialogs";
import { Dialog, DialogContent, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/overlay";
import { Badge, EmptyState, Input, Progress, Segmented, Spinner } from "@/components/ui/primitives";
import { useLibrary } from "@/hooks/queries";
import { api, errorMessage } from "@/lib/api";
import { fileUrl } from "@/lib/paths";
import type { LibraryEntry } from "@/lib/types";
import { cn, formatDuration } from "@/lib/utils";
import { useApp } from "@/stores/app";
import { latestJobFor, useJobs } from "@/stores/jobs";
import { importPaths, importUrl, libraryActions, useLibraryUi } from "./actions";
import { LibraryDetail } from "./LibraryDetail";

type Filter = "all" | "pending" | "analyzed" | "learned";

export function LibraryView() {
  const id = useApp((s) => s.libraryItem);
  return (
    <>
      {id ? <LibraryDetail id={id} /> : <LibraryGrid />}
      <UrlDialog />
      <DropZone />
    </>
  );
}

function LibraryGrid() {
  const { t } = useTranslation();
  const { data, isLoading } = useLibrary();
  const importing = useLibraryUi((s) => s.importing);
  const [query, setQuery] = React.useState("");
  const [filter, setFilter] = React.useState<Filter>("all");

  const items = (data ?? []).filter((e) => {
    if (query && !`${e.title} ${e.tags.join(" ")} ${e.notes}`.toLowerCase().includes(query.toLowerCase())) return false;
    if (filter === "pending") return !e.hasAnalysis;
    if (filter === "analyzed") return e.hasAnalysis;
    if (filter === "learned") return e.hasLearnings;
    return true;
  });

  return (
    <div className="flex h-full flex-col">
      <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border bg-surface px-6 py-3">
        <div className="mr-2">
          <h1 className="text-[16px] font-semibold tracking-tight">{t("library.title")}</h1>
          <p className="text-[12px] text-muted">{t("library.subtitle", { count: data?.length ?? 0 })}</p>
        </div>
        <div className="relative w-64">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-faint" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("library.search")} className="pl-8" />
        </div>
        <Segmented<Filter>
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: t("library.filters.all") },
            { value: "pending", label: t("library.filters.pending") },
            { value: "analyzed", label: t("library.filters.analyzed") },
            { value: "learned", label: t("library.filters.learned") },
          ]}
        />
        <div className="flex-1" />
        {importing > 0 && (
          <span className="flex items-center gap-2 text-[12px] text-muted">
            <Spinner className="size-3.5" /> {t("library.importingShort")}
          </span>
        )}
        <Button onClick={libraryActions.openUrlDialog}>
          <Link2 /> {t("library.importUrl")}
        </Button>
        <Button variant="primary" onClick={libraryActions.importFiles}>
          <Upload /> {t("library.importFiles")}
        </Button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-6">
        {isLoading && (
          <div className="flex justify-center p-10">
            <Spinner />
          </div>
        )}
        {!isLoading && (data?.length ?? 0) === 0 && (
          <EmptyState
            icon={<Clapperboard />}
            title={t("library.emptyTitle")}
            description={t("library.emptyBody")}
            action={
              <div className="flex gap-2">
                <Button onClick={libraryActions.openUrlDialog}>
                  <Link2 /> {t("library.importUrl")}
                </Button>
                <Button variant="primary" onClick={libraryActions.importFiles}>
                  <Upload /> {t("library.importFiles")}
                </Button>
              </div>
            }
          />
        )}
        {!isLoading && (data?.length ?? 0) > 0 && items.length === 0 && <EmptyState title={t("library.noMatch")} />}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-4">
          {items.map((e) => (
            <LibraryCard key={e.id} entry={e} />
          ))}
        </div>
      </div>
    </div>
  );
}

export function useEntryStatus(entry: LibraryEntry) {
  const job = useJobs((s) => latestJobFor(s.jobs, "prepare", entry.id));
  const preparing = job?.status === "running" || entry.prep.status === "running";
  return { job, preparing };
}

function LibraryCard({ entry }: { entry: LibraryEntry }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { job, preparing } = useEntryStatus(entry);
  const portrait = (entry.media?.height ?? 16) >= (entry.media?.width ?? 9);

  const status = preparing
    ? { tone: "info" as const, label: t("library.status.preparing") }
    : entry.hasLearnings
      ? { tone: "success" as const, label: t("library.status.learned") }
      : entry.hasAnalysis
        ? { tone: "accent" as const, label: t("library.status.analyzed") }
        : entry.prep.status === "error"
          ? { tone: "danger" as const, label: t("library.status.error") }
          : entry.hasManifest
            ? { tone: "neutral" as const, label: t("library.status.ready") }
            : { tone: "neutral" as const, label: t("library.status.new") };

  const remove = useMutation({
    mutationFn: () => api.libraryDelete(entry.id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["library"] }),
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <div className="group relative overflow-hidden rounded-xl border border-border bg-surface shadow-sm transition-all hover:-translate-y-px hover:border-border-strong hover:shadow-md">
      <button onClick={() => useApp.getState().openLibraryItem(entry.id)} className="block w-full text-left">
        <div className="relative aspect-[9/14] overflow-hidden bg-[#0c0c0f]">
          {entry.thumb ? (
            <img
              src={fileUrl(entry.thumb)}
              alt=""
              loading="lazy"
              className={cn("size-full transition-transform duration-300 group-hover:scale-[1.02]", portrait ? "object-cover" : "object-contain")}
            />
          ) : (
            <div className="flex size-full items-center justify-center text-white/30">
              <Clapperboard className="size-8" />
            </div>
          )}
          <span className="absolute right-2 bottom-2 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[10.5px] text-white">
            {formatDuration(entry.media?.duration)}
          </span>
          {entry.sourceKind === "url" && (
            <span className="absolute top-2 left-2 rounded bg-black/60 p-1 text-white">
              <Link2 className="size-3" />
            </span>
          )}
          {preparing && job && (
            <div className="absolute inset-x-2 bottom-8">
              <Progress value={job.progress} className="bg-white/20" />
            </div>
          )}
        </div>
        <div className="space-y-1.5 p-3">
          <p className="line-clamp-2 min-h-[2.6em] text-[12.5px] leading-snug font-medium">{entry.title}</p>
          <div className="flex items-center gap-1.5">
            <Badge tone={status.tone}>{status.label}</Badge>
            {entry.tags.slice(0, 2).map((tag) => (
              <Badge key={tag}>{tag}</Badge>
            ))}
          </div>
        </div>
      </button>
      <Menu>
        <MenuTrigger asChild>
          <button className="absolute top-2 right-2 rounded-md bg-black/55 p-1 text-white opacity-0 transition-opacity group-hover:opacity-100 data-[state=open]:opacity-100">
            <MoreHorizontal className="size-4" />
          </button>
        </MenuTrigger>
        <MenuContent align="end">
          <MenuItem onSelect={() => void api.libraryPrepare(entry.id)}>
            <RefreshCw /> {t("library.prepareAgain")}
          </MenuItem>
          <MenuItem onSelect={() => api.reveal(entry.dir)}>
            <FolderOpen /> {t("common.reveal")}
          </MenuItem>
          <MenuSeparator />
          <MenuItem
            danger
            onSelect={async () => {
              if (await confirmDialog({ title: t("common.deleteConfirm", { name: entry.title }), description: t("common.trashHint"), danger: true, confirmLabel: t("common.delete") }))
                remove.mutate();
            }}
          >
            <Trash2 /> {t("common.delete")}
          </MenuItem>
        </MenuContent>
      </Menu>
    </div>
  );
}

function UrlDialog() {
  const { t } = useTranslation();
  const open = useLibraryUi((s) => s.urlOpen);
  const setOpen = useLibraryUi((s) => s.setUrlOpen);
  const [url, setUrl] = React.useState("");
  const valid = /^https?:\/\/\S+$/.test(url.trim());

  const submit = () => {
    if (!valid) return;
    const value = url.trim();
    setOpen(false);
    setUrl("");
    void importUrl(value);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        title={t("library.urlTitle")}
        description={t("library.urlDescription")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button variant="primary" disabled={!valid} onClick={submit}>
              {t("library.urlAction")}
            </Button>
          </>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Input autoFocus value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.tiktok.com/@user/video/…" />
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Accepts video files dropped anywhere on the window while the library is open. */
function DropZone() {
  const { t } = useTranslation();
  const [over, setOver] = React.useState(false);

  React.useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        const p = event.payload;
        if (p.type === "enter" || p.type === "over") setOver(true);
        else if (p.type === "leave") setOver(false);
        else if (p.type === "drop") {
          setOver(false);
          if (p.paths.length) void importPaths(p.paths);
        }
      })
      .then((u) => {
        if (disposed) u();
        else unlisten = u;
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  if (!over) return null;
  return (
    <div className="pointer-events-none absolute inset-3 z-40 flex items-center justify-center rounded-2xl border-2 border-dashed border-accent bg-accent/10 backdrop-blur-[1px]">
      <div className="rounded-xl bg-surface px-5 py-3 text-center shadow-lg">
        <Upload className="mx-auto mb-1.5 size-5 text-accent" />
        <p className="text-[13px] font-semibold">{t("library.dropTitle")}</p>
      </div>
    </div>
  );
}
