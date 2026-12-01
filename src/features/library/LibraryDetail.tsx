import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Captions, ExternalLink, FolderOpen, GraduationCap, Images, Info, RefreshCw, ScanSearch, Sparkles, Target } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { MarkdownView } from "@/components/editor/MarkdownView";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlay";
import { Badge, EmptyState, Field, Input, Progress, Spinner, Textarea } from "@/components/ui/primitives";
import { Panel, PanelGroup, ResizeHandle } from "@/components/ui/resizable";
import { ChatPanel } from "@/features/agent/ChatPanel";
import { FOCUS_AREAS, analysisPrompt, learningPrompt } from "@/features/agent/prompts";
import { sendToSubject, useSubjectThreads } from "@/features/agent/threads";
import { MediaReview } from "@/features/review/MediaReview";
import { usePlayerBus } from "@/features/review/playerBus";
import { useFileText } from "@/hooks/queries";
import { api, errorMessage } from "@/lib/api";
import { mediaUrl } from "@/lib/paths";
import type { AnalysisJson, LibraryEntry } from "@/lib/types";
import { cn, formatBytes, formatDuration, formatShortTime } from "@/lib/utils";
import { useAgent } from "@/stores/agent";
import { useApp } from "@/stores/app";
import { draftKey, savedDraft, toggled, useFocusDrafts, type FocusDraft } from "./focusDraft";
import { useEntryStatus } from "./LibraryView";

export function LibraryDetail({ id }: { id: string }) {
  const { t } = useTranslation();
  const root = useApp((s) => s.workspace?.root);
  const { data: entry, isLoading, error } = useQuery({
    queryKey: ["library", root, "item", id],
    queryFn: () => api.libraryGet(id),
  });

  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner />
      </div>
    );
  }
  if (error || !entry) {
    return (
      <EmptyState
        title={t("library.notFound")}
        description={error ? errorMessage(error) : undefined}
        action={<Button onClick={() => useApp.getState().openLibraryItem(null)}>{t("common.back")}</Button>}
      />
    );
  }
  return <Detail entry={entry} />;
}

function Detail({ entry }: { entry: LibraryEntry }) {
  const { t } = useTranslation();
  const { job, preparing } = useEntryStatus(entry);
  const { data: manifest } = useQuery({
    queryKey: ["manifest", entry.id, entry.prep.updatedAt],
    queryFn: () => api.libraryManifest(entry.id),
    enabled: entry.hasManifest,
  });
  const [tab, setTab] = React.useState("analysis");

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border bg-surface px-3">
        <Button size="icon-sm" variant="subtle" onClick={() => useApp.getState().openLibraryItem(null)}>
          <ArrowLeft />
        </Button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold">{entry.title}</p>
          <p className="truncate text-[11.5px] text-faint">
            {formatDuration(entry.media?.duration)} · {entry.media?.width}×{entry.media?.height}
            {entry.sourceKind === "url" ? ` · ${entry.source}` : ""}
          </p>
        </div>
        {preparing && job && (
          <div className="flex w-56 items-center gap-2 text-[11.5px] text-muted">
            <Spinner className="size-3.5 shrink-0 text-accent" />
            <span className="shrink-0">{t(`jobs.steps.${job.step}`, { defaultValue: job.step })}</span>
            <Progress value={job.progress} />
          </div>
        )}
        {entry.sourceKind === "url" && (
          <Button size="sm" variant="subtle" onClick={() => api.openUrl(entry.source)}>
            <ExternalLink /> {t("library.openSource")}
          </Button>
        )}
        <Button size="sm" variant="subtle" onClick={() => api.reveal(entry.dir)}>
          <FolderOpen /> {t("common.reveal")}
        </Button>
        <Button size="sm" disabled={preparing} onClick={() => void api.libraryPrepare(entry.id)}>
          <RefreshCw /> {t("library.prepareAgain")}
        </Button>
      </header>
      <PanelGroup orientation="horizontal" className="min-h-0 flex-1">
        <Panel defaultSize="30%" minSize="280px">
          <MediaReview
            path={entry.videoPath}
            subject={entry.dir}
            subjectTitle={entry.title}
            variant="compact"
            purpose="learn"
            shots={manifest?.shots}
          />
        </Panel>
        <ResizeHandle />
        <Panel defaultSize="38%" minSize="320px">
          <Tabs value={tab} onValueChange={setTab} className="flex h-full flex-col bg-background">
            <TabsList className="bg-surface">
              <TabsTrigger value="analysis">
                <ScanSearch /> {t("library.tabs.analysis")}
              </TabsTrigger>
              <TabsTrigger value="learnings">
                <GraduationCap /> {t("library.tabs.learnings")}
              </TabsTrigger>
              <TabsTrigger value="frames">
                <Images /> {t("library.tabs.frames")}
              </TabsTrigger>
              <TabsTrigger value="transcript">
                <Captions /> {t("library.tabs.transcript")}
              </TabsTrigger>
              <TabsTrigger value="info">
                <Info /> {t("library.tabs.info")}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="analysis" className="min-h-0 flex-1 overflow-y-auto data-[state=inactive]:hidden">
              <AnalysisTab entry={entry} preparing={preparing} onLearned={() => setTab("learnings")} />
            </TabsContent>
            <TabsContent value="learnings" className="min-h-0 flex-1 overflow-y-auto data-[state=inactive]:hidden">
              <LearningsTab entry={entry} />
            </TabsContent>
            <TabsContent value="frames" className="min-h-0 flex-1 overflow-y-auto data-[state=inactive]:hidden">
              <FramesTab entry={entry} frames={manifest?.frames ?? []} preparing={preparing} />
            </TabsContent>
            <TabsContent value="transcript" className="min-h-0 flex-1 overflow-y-auto data-[state=inactive]:hidden">
              <TranscriptTab entry={entry} note={manifest?.transcript.note ?? null} />
            </TabsContent>
            <TabsContent value="info" className="min-h-0 flex-1 overflow-y-auto data-[state=inactive]:hidden">
              <InfoTab entry={entry} loudness={manifest?.audio.loudness ?? null} shotCount={manifest?.shotCount} avgShot={manifest?.averageShotSeconds} />
            </TabsContent>
          </Tabs>
        </Panel>
        <ResizeHandle />
        <Panel defaultSize="32%" minSize="300px">
          <ChatPanel subject={entry.dir} title={entry.title} />
        </Panel>
      </PanelGroup>
    </div>
  );
}

function AnalysisTab({ entry, preparing, onLearned }: { entry: LibraryEntry; preparing: boolean; onLearned: () => void }) {
  const { t } = useTranslation();
  const { data: analysis } = useFileText(entry.hasAnalysis ? `${entry.dir}/analysis.md` : null);
  const { data: suggestionsRaw } = useFileText(entry.hasSuggestions ? `${entry.dir}/analysis.json` : null);
  // Only this video's own conversation blocks a new analysis; other threads run in their own processes.
  const { threads } = useSubjectThreads(entry.dir);
  const busy = useAgent((s) => threads.some((th) => s.busy[th.id]));
  const suggestions = React.useMemo<AnalysisJson | null>(() => {
    if (!suggestionsRaw) return null;
    try {
      return JSON.parse(suggestionsRaw) as AnalysisJson;
    } catch {
      return null;
    }
  }, [suggestionsRaw]);

  const analyze = async () => {
    try {
      await sendToSubject(entry.dir, analysisPrompt(entry), [], entry.title);
      toast.success(t("library.analysisStarted"));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  if (preparing || (!entry.hasManifest && entry.prep.status !== "error")) {
    return (
      <EmptyState
        icon={<Spinner />}
        title={t("library.preparingTitle")}
        description={t("library.preparingBody")}
        action={
          !preparing ? (
            <Button variant="primary" onClick={() => void api.libraryPrepare(entry.id)}>
              {t("library.prepare")}
            </Button>
          ) : undefined
        }
      />
    );
  }

  if (entry.prep.status === "error") {
    return (
      <EmptyState
        title={t("library.prepareFailed")}
        description={entry.prep.error ?? undefined}
        action={<Button onClick={() => void api.libraryPrepare(entry.id)}>{t("common.retry")}</Button>}
      />
    );
  }

  if (!entry.hasAnalysis) {
    return (
      <EmptyState
        icon={<Sparkles />}
        title={t("library.readyTitle")}
        description={t("library.readyBody")}
        action={
          <Button variant="primary" disabled={busy} onClick={analyze}>
            <Sparkles /> {t("library.analyze")}
          </Button>
        }
      />
    );
  }

  return (
    <div className="space-y-6 p-5">
      <FocusPicker entry={entry} suggestions={suggestions} onSent={onLearned} />
      <div className="rounded-xl border border-border bg-surface p-5 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <p className="text-[12px] font-semibold tracking-wide text-faint uppercase">analysis.md</p>
          <Button size="xs" variant="subtle" onClick={() => useApp.getState().openKnowledge(`${entry.dir}/analysis.md`)}>
            {t("library.openInKnowledge")}
          </Button>
        </div>
        {analysis ? <MarkdownView source={analysis} /> : <Spinner />}
      </div>
    </div>
  );
}

function FocusPicker({ entry, suggestions, onSent }: { entry: LibraryEntry; suggestions: AnalysisJson | null; onSent: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const root = useApp((s) => s.workspace?.root ?? "");
  const key = draftKey(root, entry.id);
  const saved = React.useMemo(() => savedDraft(entry.focus), [entry.focus]);
  const { areas, picked, note } = useFocusDrafts((s) => s.drafts[key]) ?? saved;
  const items = suggestions?.suggestions ?? [];
  const chosen = items.filter((s) => picked.includes(s.id));
  // Each change applies to the latest draft in the store, never to this render's copy.
  const change = (fn: (draft: FocusDraft) => FocusDraft) => useFocusDrafts.getState().update(key, saved, fn);
  const toggleArea = (area: string) => change((d) => ({ ...d, areas: toggled(d.areas, area) }));
  const togglePick = (id: string) => change((d) => ({ ...d, picked: toggled(d.picked, id) }));

  const send = useMutation({
    mutationFn: async () => {
      const draft = useFocusDrafts.getState().drafts[key] ?? saved;
      const focus = { areas: draft.areas, note: draft.note, at: new Date().toISOString() };
      await api.libraryUpdate(entry.id, { focus });
      const picks = items.filter((s) => draft.picked.includes(s.id));
      await sendToSubject(entry.dir, learningPrompt(entry, draft.areas, draft.note, picks), [], entry.title);
    },
    onSuccess: () => {
      toast.success(t("library.learningStarted"));
      void qc.invalidateQueries({ queryKey: ["library"] });
      onSent();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <div className="rounded-xl border border-accent/30 bg-accent-soft/40 p-5">
      <div className="flex items-start gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
          <Target className="size-4" />
        </span>
        <div>
          <p className="text-[14px] font-semibold">{t("library.focusTitle")}</p>
          <p className="mt-0.5 text-[12.5px] text-muted">{suggestions?.summary || t("library.focusBody")}</p>
        </div>
      </div>

      {items.length > 0 && (
        <div className="mt-4 space-y-1.5">
          <p className="text-[11.5px] font-semibold tracking-wide text-faint uppercase">{t("library.highlights")}</p>
          {items.map((s) => (
            <button
              key={s.id}
              onClick={() => togglePick(s.id)}
              className={cn(
                "flex w-full items-start gap-2.5 rounded-lg border bg-surface px-3 py-2 text-left transition-colors",
                picked.includes(s.id) ? "border-accent ring-1 ring-accent/40" : "border-border hover:border-border-strong",
              )}
            >
              <input type="checkbox" readOnly checked={picked.includes(s.id)} className="mt-0.5 size-3.5 accent-[var(--accent)]" />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-[12.5px] font-medium">
                  {s.title}
                  <Badge>{t(`areas.${s.area}`, { defaultValue: s.area })}</Badge>
                </span>
                {s.detail && <span className="mt-0.5 block text-[12px] leading-relaxed text-muted">{s.detail}</span>}
              </span>
              {s.time != null && (
                <span
                  onClick={(e) => {
                    e.stopPropagation();
                    usePlayerBus.getState().seek(entry.videoPath, s.time ?? 0);
                  }}
                  className="shrink-0 rounded bg-surface-3 px-1.5 py-0.5 font-mono text-[10.5px] text-muted hover:text-foreground"
                >
                  {formatShortTime(s.time)}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      <div className="mt-4">
        <p className="mb-1.5 text-[11.5px] font-semibold tracking-wide text-faint uppercase">{t("library.areasTitle")}</p>
        <div className="flex flex-wrap gap-1.5">
          {FOCUS_AREAS.map((a) => (
            <button
              key={a}
              onClick={() => toggleArea(a)}
              className={cn(
                "h-7 rounded-full border px-3 text-[12px] font-medium transition-colors",
                areas.includes(a) ? "border-accent bg-accent text-accent-foreground" : "border-border bg-surface text-muted hover:text-foreground",
              )}
            >
              {t(`areas.${a}`)}
            </button>
          ))}
        </div>
      </div>

      <Textarea
        className="mt-4"
        rows={3}
        value={note}
        onChange={(e) => {
          const value = e.target.value;
          change((d) => ({ ...d, note: value }));
        }}
        placeholder={t("library.notePlaceholder")}
      />
      <div className="mt-3 flex items-center justify-between gap-3">
        <p className="text-[11.5px] text-muted">{t("library.focusFooter")}</p>
        <Button variant="primary" disabled={send.isPending || (areas.length === 0 && chosen.length === 0 && !note.trim())} onClick={() => send.mutate()}>
          {send.isPending ? <Spinner className="size-3.5" /> : <GraduationCap />} {t("library.extract")}
        </Button>
      </div>
    </div>
  );
}

function LearningsTab({ entry }: { entry: LibraryEntry }) {
  const { t } = useTranslation();
  const { data } = useFileText(entry.hasLearnings ? `${entry.dir}/learnings.md` : null);
  if (!entry.hasLearnings) return <EmptyState icon={<GraduationCap />} title={t("library.noLearningsTitle")} description={t("library.noLearningsBody")} />;
  return (
    <div className="space-y-4 p-5">
      <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-3 shadow-sm">
        <p className="text-[12.5px] text-muted">{t("library.reviewChangesHint")}</p>
        <Button size="sm" variant="primary" onClick={() => useApp.getState().openKnowledge(null, "changes")}>
          {t("library.reviewChanges")}
        </Button>
      </div>
      <div className="rounded-xl border border-border bg-surface p-5 shadow-sm">{data ? <MarkdownView source={data} /> : <Spinner />}</div>
    </div>
  );
}

function FramesTab({ entry, frames, preparing }: { entry: LibraryEntry; frames: { index: number; t: number; label: string; reason: string; file: string }[]; preparing: boolean }) {
  const { t } = useTranslation();
  const workspace = useApp((s) => s.workspace)!;
  if (frames.length === 0) return <EmptyState icon={preparing ? <Spinner /> : <Images />} title={t("library.noFrames")} />;
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2 p-4">
      {frames.map((f) => (
        <button
          key={f.index}
          onClick={() => usePlayerBus.getState().seek(entry.videoPath, f.t)}
          className="group overflow-hidden rounded-lg border border-border bg-surface text-left transition-colors hover:border-accent"
        >
          <img src={mediaUrl(workspace.root, f.file, workspace.separator)} alt="" loading="lazy" className="aspect-[9/16] w-full bg-black object-cover" />
          <div className="flex items-center justify-between px-1.5 py-1 text-[10.5px]">
            <span className="font-mono text-muted">{f.label}</span>
            {f.reason === "hook" && <span className="font-semibold text-accent-text">hook</span>}
          </div>
        </button>
      ))}
    </div>
  );
}

function TranscriptTab({ entry, note }: { entry: LibraryEntry; note: string | null }) {
  const { t } = useTranslation();
  const { data } = useQuery({
    queryKey: ["transcript", entry.id, entry.prep.updatedAt],
    queryFn: () => api.libraryTranscript(entry.id),
  });
  if (!data || data.segments.length === 0) {
    return (
      <EmptyState
        icon={<Captions />}
        title={t("library.noTranscript")}
        description={note ? `${t("library.noTranscriptBody")} (${note})` : t("library.noTranscriptBody")}
        action={
          <Button size="sm" onClick={() => useApp.getState().openSettings("tools")}>
            {t("library.setupWhisper")}
          </Button>
        }
      />
    );
  }
  return (
    <div className="p-3">
      <p className="px-2 pb-2 text-[11.5px] text-faint">
        {t(`library.transcriptSource.${data.source}`)} {data.language ? `· ${data.language}` : ""}
      </p>
      {data.segments.map((s, i) => (
        <button
          key={i}
          onClick={() => usePlayerBus.getState().seek(entry.videoPath, s.start)}
          className="flex w-full gap-3 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-surface-2"
        >
          <span className="shrink-0 pt-0.5 font-mono text-[11px] text-faint">{formatShortTime(s.start)}</span>
          <span className="selectable text-[13px] leading-relaxed">{s.text}</span>
        </button>
      ))}
    </div>
  );
}

function InfoTab({
  entry,
  loudness,
  shotCount,
  avgShot,
}: {
  entry: LibraryEntry;
  loudness: { integrated: number; range: number; truePeak: number } | null;
  shotCount?: number;
  avgShot?: number;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [title, setTitle] = React.useState(entry.title);
  const [tags, setTags] = React.useState(entry.tags.join(", "));
  const [notes, setNotes] = React.useState(entry.notes);
  const meta = (entry.sourceMeta ?? {}) as Record<string, unknown>;

  const save = useMutation({
    mutationFn: () => api.libraryUpdate(entry.id, { title, tags: tags.split(",").map((x) => x.trim()), notes }),
    onSuccess: () => {
      toast.success(t("common.saved"));
      void qc.invalidateQueries({ queryKey: ["library"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const facts: [string, string][] = [
    [t("library.info.duration"), formatDuration(entry.media?.duration)],
    [t("library.info.resolution"), entry.media ? `${entry.media.width}×${entry.media.height}` : "–"],
    [t("library.info.fps"), entry.media?.fps ? entry.media.fps.toFixed(2) : "–"],
    [t("library.info.codec"), [entry.media?.videoCodec, entry.media?.audioCodec].filter(Boolean).join(" / ") || "–"],
    [t("library.info.size"), formatBytes(entry.media?.size)],
    [t("library.info.shots"), shotCount != null ? `${shotCount} · ${avgShot?.toFixed(2)}s` : "–"],
    [t("library.info.loudness"), loudness ? `${loudness.integrated.toFixed(1)} LUFS · ${loudness.truePeak.toFixed(1)} dBTP` : "–"],
  ];
  const stats: [string, unknown][] = [
    [t("library.info.views"), meta.viewCount],
    [t("library.info.likes"), meta.likeCount],
    [t("library.info.comments"), meta.commentCount],
    [t("library.info.shares"), meta.repostCount],
  ];

  return (
    <div className="space-y-5 p-5">
      <div className="grid grid-cols-2 gap-x-6 gap-y-2.5 rounded-xl border border-border bg-surface p-4 shadow-sm">
        {facts.map(([k, v]) => (
          <div key={k}>
            <p className="text-[11px] text-faint">{k}</p>
            <p className="text-[12.5px] font-medium tabular">{v}</p>
          </div>
        ))}
      </div>
      {entry.sourceKind === "url" && (
        <div className="rounded-xl border border-border bg-surface p-4 shadow-sm">
          <p className="text-[12.5px] font-semibold">{String(meta.uploader ?? meta.channel ?? "")}</p>
          {typeof meta.description === "string" && <p className="selectable mt-1 text-[12.5px] whitespace-pre-wrap text-muted">{meta.description}</p>}
          <div className="mt-3 flex flex-wrap gap-4">
            {stats
              .filter(([, v]) => typeof v === "number")
              .map(([k, v]) => (
                <div key={k}>
                  <p className="text-[11px] text-faint">{k}</p>
                  <p className="text-[13px] font-semibold tabular">{Number(v).toLocaleString()}</p>
                </div>
              ))}
          </div>
          {typeof meta.track === "string" && <p className="mt-2 text-[12px] text-muted">♪ {meta.track}{typeof meta.artist === "string" ? ` — ${meta.artist}` : ""}</p>}
        </div>
      )}
      <div className="space-y-3">
        <Field label={t("library.info.title")}>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label={t("library.info.tags")} hint={t("library.info.tagsHint")}>
          <Input value={tags} onChange={(e) => setTags(e.target.value)} />
        </Field>
        <Field label={t("library.info.notes")}>
          <Textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t("library.info.notesPlaceholder")} />
        </Field>
        <Button variant="primary" disabled={save.isPending} onClick={() => save.mutate()}>
          {t("common.save")}
        </Button>
      </div>
    </div>
  );
}
