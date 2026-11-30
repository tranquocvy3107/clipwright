import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  Brush,
  Circle,
  CircleCheck,
  Grid3x3,
  MapPin,
  MousePointer2,
  Pause,
  Play,
  Repeat,
  Send,
  Smartphone,
  Square,
  StepBack,
  StepForward,
  Timer,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Menu, MenuCheck, MenuContent, MenuTrigger, Tip } from "@/components/ui/overlay";
import { Badge, Kbd, Spinner, Textarea } from "@/components/ui/primitives";
import { sendToSubject } from "@/features/agent/threads";
import { api, errorMessage } from "@/lib/api";
import { isImage, mediaUrl } from "@/lib/paths";
import type { ImageInput, ManifestShot } from "@/lib/types";
import { cn, formatShortTime, formatTimecode, uid } from "@/lib/utils";
import { useApp } from "@/stores/app";
import { compositeNote, composeReviewText, numberedNotes, timeLabel } from "./compose";
import { bounds, boxFrom, isTooSmall, isVisibleAt, penPath, simplify, sortAnnotations } from "./geometry";
import { usePlayerBus } from "./playerBus";
import { COLORS, type Annotation, type Shape, type Tool } from "./types";

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const TOOLS: { tool: Tool; icon: React.ReactNode; key: string }[] = [
  { tool: "select", icon: <MousePointer2 />, key: "V" },
  { tool: "pin", icon: <MapPin />, key: "P" },
  { tool: "rect", icon: <Square />, key: "R" },
  { tool: "ellipse", icon: <Circle />, key: "E" },
  { tool: "arrow", icon: <ArrowUpRight />, key: "A" },
  { tool: "pen", icon: <Brush />, key: "D" },
];

const MAX_IMAGES = 12;

export function MediaReview({
  path,
  subject,
  subjectTitle,
  variant = "full",
  shots,
  purpose = "fix",
}: {
  path: string;
  subject: string;
  subjectTitle?: string;
  variant?: "full" | "compact";
  shots?: ManifestShot[];
  /** "fix": notes are change requests; "learn": notes mark moments to study (reference videos). */
  purpose?: "fix" | "learn";
}) {
  const { t } = useTranslation();
  const workspace = useApp((s) => s.workspace)!;
  const still = isImage(path);
  const url = mediaUrl(workspace.root, path, workspace.separator);
  const { data: info } = useQuery({ queryKey: ["probe", path], queryFn: () => api.mediaProbe(path), staleTime: 60_000 });

  const stageRef = React.useRef<HTMLDivElement>(null);
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const [natural, setNatural] = React.useState<{ w: number; h: number } | null>(null);
  const [box, setBox] = React.useState<Box>({ left: 0, top: 0, width: 0, height: 0 });

  const [annotations, setAnnotations] = React.useState<Annotation[]>([]);
  const loadedFor = React.useRef<string | null>(null);
  const [tool, setTool] = React.useState<Tool>("rect");
  const [color, setColor] = React.useState<string>(COLORS[0]);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState<Shape | null>(null);
  const draftStart = React.useRef<[number, number] | null>(null);
  const penPoints = React.useRef<[number, number][]>([]);

  const [time, setTime] = React.useState(0);
  const [duration, setDuration] = React.useState(0);
  const [playing, setPlaying] = React.useState(false);
  const [rate, setRate] = React.useState(1);
  const [loop, setLoop] = React.useState(false);
  const [muted, setMuted] = React.useState(false);
  const [rangeIn, setRangeIn] = React.useState<number | null>(null);
  const [safeZone, setSafeZone] = React.useState(false);
  const [grid, setGrid] = React.useState(false);
  const [sending, setSending] = React.useState(false);

  const fps = info?.fps && info.fps > 1 ? info.fps : 30;
  const numbers = React.useMemo(() => numberedNotes(annotations), [annotations]);
  const sorted = React.useMemo(() => sortAnnotations(annotations), [annotations]);
  const openNotes = sorted.filter((a) => a.status === "open");

  // ---------------------------------------------------------------- load / save
  React.useEffect(() => {
    let cancelled = false;
    loadedFor.current = null;
    setAnnotations([]);
    setSelectedId(null);
    setEditingId(null);
    setRangeIn(null);
    setNatural(null);
    setTime(0);
    setPlaying(false);
    api
      .reviewLoad(path)
      .then((doc) => {
        if (cancelled) return;
        setAnnotations(doc.annotations as Annotation[]);
        loadedFor.current = path;
      })
      .catch(() => {
        loadedFor.current = path;
      });
    return () => {
      cancelled = true;
    };
  }, [path]);

  React.useEffect(() => {
    if (loadedFor.current !== path) return;
    const id = window.setTimeout(() => {
      api.reviewSave(path, annotations).catch((e) => toast.error(errorMessage(e)));
    }, 400);
    return () => window.clearTimeout(id);
  }, [annotations, path]);

  // ---------------------------------------------------------------- layout
  React.useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const compute = () => {
      const cw = el.clientWidth;
      const ch = el.clientHeight;
      if (!natural || cw === 0 || ch === 0) return;
      const scale = Math.min(cw / natural.w, ch / natural.h);
      const width = natural.w * scale;
      const height = natural.h * scale;
      setBox({ left: (cw - width) / 2, top: (ch - height) / 2, width, height });
    };
    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(el);
    return () => ro.disconnect();
  }, [natural]);

  // Smooth playhead while playing.
  React.useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const v = videoRef.current;
      if (v) setTime(v.currentTime);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  // ---------------------------------------------------------------- playback
  const seek = React.useCallback(
    (t: number) => {
      const v = videoRef.current;
      if (!v) return;
      const clamped = Math.min(Math.max(0, t), v.duration || duration || 0);
      v.currentTime = clamped;
      setTime(clamped);
    },
    [duration],
  );

  const togglePlay = React.useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) void v.play();
    else v.pause();
  }, []);

  const step = React.useCallback(
    (frames: number) => {
      const v = videoRef.current;
      if (!v) return;
      v.pause();
      seek(v.currentTime + frames / fps);
    },
    [fps, seek],
  );

  const request = usePlayerBus((s) => s.request);
  React.useEffect(() => {
    if (request && request.path === path) {
      videoRef.current?.pause();
      seek(request.time);
    }
  }, [request, path, seek]);

  // ---------------------------------------------------------------- annotations
  const update = (id: string, patch: Partial<Annotation>) =>
    setAnnotations((list) => list.map((a) => (a.id === id ? { ...a, ...patch } : a)));

  const remove = (id: string) => {
    setAnnotations((list) => list.filter((a) => a.id !== id));
    if (selectedId === id) setSelectedId(null);
    if (editingId === id) setEditingId(null);
  };

  const create = (shape: Shape, extra?: Partial<Annotation>) => {
    const a: Annotation = {
      id: uid("n"),
      time: still ? null : Math.round((videoRef.current?.currentTime ?? time) * 100) / 100,
      timeEnd: null,
      shape,
      color,
      comment: "",
      status: "open",
      createdAt: new Date().toISOString(),
      ...extra,
    };
    setAnnotations((list) => [...list, a]);
    setSelectedId(a.id);
    setEditingId(a.id);
    setTool("select");
    return a;
  };

  const markRange = React.useCallback(
    (point: "in" | "out") => {
      if (still) return;
      const now = Math.round((videoRef.current?.currentTime ?? time) * 100) / 100;
      if (point === "in") {
        setRangeIn(now);
        toast(t("review.rangeInSet", { time: formatShortTime(now) }));
        return;
      }
      if (rangeIn == null) {
        toast(t("review.rangeNeedsIn"));
        return;
      }
      const [a, b] = rangeIn <= now ? [rangeIn, now] : [now, rangeIn];
      videoRef.current?.pause();
      create({ type: "none" }, { time: a, timeEnd: Math.max(b, a + 0.1) });
      setRangeIn(null);
    },
    [rangeIn, still, time, t], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const point = (e: React.PointerEvent): [number, number] => {
    const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    return [(e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height];
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    if (tool === "select") {
      setSelectedId(null);
      setEditingId(null);
      return;
    }
    videoRef.current?.pause();
    const [x, y] = point(e);
    if (tool === "pin") {
      create({ type: "pin", x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 });
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    draftStart.current = [x, y];
    if (tool === "pen") {
      penPoints.current = [[x, y]];
      setDraft({ type: "pen", points: [[x, y]] });
    } else if (tool === "arrow") setDraft({ type: "arrow", x1: x, y1: y, x2: x, y2: y });
    else setDraft(boxFrom(tool, x, y, x, y));
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draftStart.current) return;
    const [x, y] = point(e);
    const [sx, sy] = draftStart.current;
    if (tool === "pen") {
      penPoints.current.push([x, y]);
      setDraft({ type: "pen", points: [...penPoints.current] });
    } else if (tool === "arrow") setDraft({ type: "arrow", x1: sx, y1: sy, x2: x, y2: y });
    else if (tool === "rect" || tool === "ellipse") setDraft(boxFrom(tool, sx, sy, x, y));
  };

  const onPointerUp = () => {
    if (!draftStart.current || !draft) return;
    draftStart.current = null;
    let shape = draft;
    if (shape.type === "pen") shape = { type: "pen", points: simplify(shape.points) };
    if (shape.type === "arrow") {
      const r = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;
      shape = { type: "arrow", x1: r(shape.x1), y1: r(shape.y1), x2: r(shape.x2), y2: r(shape.y2) };
    }
    setDraft(null);
    if (!isTooSmall(shape)) create(shape);
  };

  // ---------------------------------------------------------------- send to agent
  const send = async (ids?: string[]) => {
    const targets = sorted.filter((a) => (ids ? ids.includes(a.id) : a.status === "open"));
    if (targets.length === 0) {
      toast(t("review.nothingToSend"));
      return;
    }
    if (targets.some((a) => !a.comment.trim())) {
      toast.warning(t("review.emptyComments"));
    }
    setSending(true);
    try {
      const images: ImageInput[] = [];
      const notes: { annotation: Annotation; number: number; image?: number }[] = [];
      for (const a of targets) {
        const number = numbers.get(a.id) ?? notes.length + 1;
        let image: number | undefined;
        if (images.length < MAX_IMAGES && !(a.shape.type === "none" && a.timeEnd != null)) {
          const frame = await api.mediaFrame(path, a.time ?? 0, 1280);
          const composite = a.shape.type === "none" ? frame : await compositeNote(frame, a, number);
          images.push({ mediaType: "image/jpeg", data: composite });
          image = images.length;
        }
        notes.push({ annotation: a, number, image });
      }
      const text = composeReviewText({ path, media: info, notes, purpose });
      await sendToSubject(subject, text, images, subjectTitle);
      const sentAt = new Date().toISOString();
      const sentIds = new Set(targets.map((a) => a.id));
      setAnnotations((list) => list.map((a) => (sentIds.has(a.id) ? { ...a, status: "sent", sentAt } : a)));
      toast.success(t("review.sent", { count: targets.length }));
    } catch (e) {
      toast.error(t("review.sendFailed"), { description: errorMessage(e) });
    } finally {
      setSending(false);
    }
  };

  // ---------------------------------------------------------------- keyboard
  const keyHandler = React.useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandler.current = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
    if (document.querySelector("[role=dialog]")) return;
    const key = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && key === "enter") {
      e.preventDefault();
      void send();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const toolByKey = TOOLS.find((x) => x.key.toLowerCase() === key);
    if (toolByKey) {
      setTool(toolByKey.tool);
      return;
    }
    switch (key) {
      case " ":
      case "k":
        e.preventDefault();
        togglePlay();
        break;
      case "arrowleft":
        e.preventDefault();
        if (e.shiftKey) seek((videoRef.current?.currentTime ?? 0) - 1);
        else step(-1);
        break;
      case "arrowright":
        e.preventDefault();
        if (e.shiftKey) seek((videoRef.current?.currentTime ?? 0) + 1);
        else step(1);
        break;
      case "i":
        markRange("in");
        break;
      case "o":
        markRange("out");
        break;
      case "m":
        setMuted((m) => !m);
        break;
      case "delete":
      case "backspace":
        if (selectedId) remove(selectedId);
        break;
      case "escape":
        setDraft(null);
        draftStart.current = null;
        setEditingId(null);
        setSelectedId(null);
        setRangeIn(null);
        break;
    }
  };
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyHandler.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---------------------------------------------------------------- render helpers
  const X = (v: number) => v * box.width;
  const Y = (v: number) => v * box.height;
  const visible = annotations.filter((a) => a.id === selectedId || still || (!playing && isVisibleAt(a, time)) || (playing && isVisibleAt(a, time, 0.25)));

  const renderShape = (shape: Shape, stroke: string, key: string, selected = false, onSelect?: () => void) => {
    const sw = selected ? 3.5 : 2.5;
    const common = {
      stroke,
      strokeWidth: sw,
      fill: "none",
      strokeLinecap: "round" as const,
      strokeLinejoin: "round" as const,
      style: { filter: "drop-shadow(0 1px 2px rgba(0,0,0,.6))", cursor: onSelect ? "pointer" : undefined },
      onPointerDown: onSelect
        ? (e: React.PointerEvent) => {
            if (tool !== "select") return;
            e.stopPropagation();
            onSelect();
          }
        : undefined,
    };
    switch (shape.type) {
      case "rect":
        return <rect key={key} x={X(shape.x)} y={Y(shape.y)} width={X(shape.w)} height={Y(shape.h)} rx={3} {...common} />;
      case "ellipse":
        return (
          <ellipse key={key} cx={X(shape.x + shape.w / 2)} cy={Y(shape.y + shape.h / 2)} rx={X(shape.w / 2)} ry={Y(shape.h / 2)} {...common} />
        );
      case "arrow": {
        const [x1, y1, x2, y2] = [X(shape.x1), Y(shape.y1), X(shape.x2), Y(shape.y2)];
        const angle = Math.atan2(y2 - y1, x2 - x1);
        const head = 13;
        const p1 = `${x2 - head * Math.cos(angle - 0.45)},${y2 - head * Math.sin(angle - 0.45)}`;
        const p2 = `${x2 - head * Math.cos(angle + 0.45)},${y2 - head * Math.sin(angle + 0.45)}`;
        return (
          <g key={key} {...common}>
            <line x1={x1} y1={y1} x2={x2} y2={y2} />
            <polygon points={`${x2},${y2} ${p1} ${p2}`} fill={stroke} />
          </g>
        );
      }
      case "pen":
        return <path key={key} d={penPath(shape.points.map(([x, y]) => [X(x), Y(y)]))} {...common} />;
      default:
        return null;
    }
  };

  const editing = annotations.find((a) => a.id === editingId);
  const editorPos = (() => {
    if (!editing) return null;
    const b = bounds(editing.shape);
    const stageW = stageRef.current?.clientWidth ?? 0;
    const width = 260;
    let left = box.left + (b ? X(b.x + b.w) + 12 : box.width / 2 - width / 2);
    let top = box.top + (b ? Y(b.y) : 16);
    if (left + width > stageW - 8) left = box.left + (b ? X(b.x) - width - 12 : 8);
    left = Math.max(8, Math.min(left, stageW - width - 8));
    top = Math.max(8, top);
    return { left, top, width };
  })();

  const compact = variant === "compact";

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      {/* toolbar (wraps onto two rows in narrow panels) */}
      <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-1 border-b border-border px-2 py-1">
        <div className="flex items-center gap-0.5 rounded-md border border-border bg-surface-2 p-0.5">
          {TOOLS.map((x) => (
            <Tip key={x.tool} label={t(`review.tools.${x.tool}`)} shortcut={x.key}>
              <button
                onClick={() => setTool(x.tool)}
                className={cn(
                  "flex size-7 items-center justify-center rounded-[5px] text-muted transition-colors hover:text-foreground [&_svg]:size-3.5",
                  tool === x.tool && "bg-surface text-foreground shadow-sm",
                )}
              >
                {x.icon}
              </button>
            </Tip>
          ))}
        </div>
        <div className="ml-1 flex items-center gap-1">
          {COLORS.map((c) => (
            <button
              key={c}
              onClick={() => {
                setColor(c);
                if (selectedId) update(selectedId, { color: c });
              }}
              className={cn("size-4 rounded-full ring-offset-2 ring-offset-surface transition-shadow", color === c && "ring-2 ring-foreground/60")}
              style={{ backgroundColor: c }}
              aria-label={c}
            />
          ))}
        </div>
        {!still && (
          <Tip label={t("review.rangeHint")} shortcut="I / O">
            <Button size="xs" variant={rangeIn != null ? "secondary" : "subtle"} className="ml-1" onClick={() => markRange(rangeIn == null ? "in" : "out")}>
              <Timer />
              {rangeIn == null ? t("review.rangeStart") : t("review.rangeEnd", { time: formatShortTime(rangeIn) })}
            </Button>
          </Tip>
        )}
        <div className="flex-1" />
        <Tip label={t("review.safeZone")}>
          <Button size="icon-sm" variant={safeZone ? "secondary" : "subtle"} onClick={() => setSafeZone((v) => !v)}>
            <Smartphone />
          </Button>
        </Tip>
        <Tip label={t("review.grid")}>
          <Button size="icon-sm" variant={grid ? "secondary" : "subtle"} onClick={() => setGrid((v) => !v)}>
            <Grid3x3 />
          </Button>
        </Tip>
        <Tip label={t("review.sendHint")} shortcut="Ctrl Enter">
          <Button size="sm" variant="primary" className="ml-1" disabled={sending || openNotes.length === 0} onClick={() => void send()}>
            {sending ? <Spinner className="size-3.5" /> : <Send />}
            {compact ? openNotes.length || "" : openNotes.length ? t("review.send", { count: openNotes.length }) : t("review.sendNone")}
          </Button>
        </Tip>
      </div>

      {/* stage */}
      <div ref={stageRef} className="relative min-h-0 flex-1 overflow-hidden bg-[#0c0c0f]">
        {still ? (
          <img
            src={url}
            alt=""
            draggable={false}
            onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            className="absolute select-none"
            style={{ left: box.left, top: box.top, width: box.width || undefined, height: box.height || undefined }}
          />
        ) : (
          <video
            ref={videoRef}
            src={url}
            preload="auto"
            muted={muted}
            loop={loop}
            playsInline
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              setNatural({ w: v.videoWidth || 1080, h: v.videoHeight || 1920 });
              setDuration(v.duration || 0);
              v.playbackRate = rate;
            }}
            onDurationChange={(e) => setDuration(e.currentTarget.duration || 0)}
            onTimeUpdate={(e) => !playing && setTime(e.currentTarget.currentTime)}
            onPlay={() => setPlaying(true)}
            onPause={(e) => {
              setPlaying(false);
              setTime(e.currentTarget.currentTime);
            }}
            onClick={togglePlay}
            className="absolute"
            style={{ left: box.left, top: box.top, width: box.width || undefined, height: box.height || undefined }}
          />
        )}

        {box.width > 0 && (
          <div className="pointer-events-none absolute" style={{ left: box.left, top: box.top, width: box.width, height: box.height }}>
            {grid && (
              <div className="absolute inset-0">
                {[1, 2].map((i) => (
                  <React.Fragment key={i}>
                    <div className="absolute top-0 bottom-0 w-px bg-white/25" style={{ left: `${(i * 100) / 3}%` }} />
                    <div className="absolute right-0 left-0 h-px bg-white/25" style={{ top: `${(i * 100) / 3}%` }} />
                  </React.Fragment>
                ))}
              </div>
            )}
            {safeZone && <SafeZone />}
          </div>
        )}

        {box.width > 0 && (
          <svg
            className={cn("absolute", tool === "select" ? "cursor-default" : "cursor-crosshair")}
            style={{ left: box.left, top: box.top, width: box.width, height: box.height, touchAction: "none" }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={() => {
              draftStart.current = null;
              setDraft(null);
            }}
          >
            {visible.map((a) =>
              renderShape(a.shape, a.color, a.id, a.id === selectedId, () => {
                setSelectedId(a.id);
                setEditingId(a.id);
              }),
            )}
            {draft && renderShape(draft, color, "draft")}
          </svg>
        )}

        {/* pins and number badges */}
        {box.width > 0 &&
          visible.map((a) => {
            const b = bounds(a.shape);
            if (!b) return null;
            const pin = a.shape.type === "pin";
            // Arrows get their badge at the tail so it never hides the arrowhead.
            const anchor =
              a.shape.type === "arrow" ? { x: a.shape.x1, y: a.shape.y1 } : { x: pin ? b.x : b.x + b.w, y: b.y };
            const left = box.left + X(anchor.x);
            const top = box.top + Y(anchor.y);
            return (
              <button
                key={`badge-${a.id}`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => {
                  setSelectedId(a.id);
                  setEditingId(a.id);
                }}
                className={cn(
                  "absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full font-semibold text-white shadow-md ring-2 ring-white/90 transition-transform",
                  pin ? "size-6 text-[11px]" : "size-5 text-[10px]",
                  a.id === selectedId && "scale-110",
                )}
                style={{ left, top, backgroundColor: a.color }}
              >
                {numbers.get(a.id)}
              </button>
            );
          })}

        {editing && editorPos && (
          <NoteEditor
            key={editing.id}
            annotation={editing}
            number={numbers.get(editing.id) ?? 0}
            style={{ left: editorPos.left, top: editorPos.top, width: editorPos.width }}
            onChange={(comment) => update(editing.id, { comment })}
            onClose={() => setEditingId(null)}
            onDelete={() => remove(editing.id)}
          />
        )}

        {!still && rangeIn != null && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 rounded-full bg-black/70 px-3 py-1 text-[11.5px] text-white">
            {t("review.rangeActive", { time: formatShortTime(rangeIn) })}
          </div>
        )}
      </div>

      {/* controls */}
      {!still && (
        <div className="shrink-0 border-t border-border">
          <Timeline
            time={time}
            duration={duration}
            annotations={sorted}
            numbers={numbers}
            shots={shots}
            rangeIn={rangeIn}
            selectedId={selectedId}
            onSeek={(v) => {
              videoRef.current?.pause();
              seek(v);
            }}
            onSelect={(a) => {
              setSelectedId(a.id);
              seek(a.time ?? 0);
            }}
          />
          <div className="flex h-9 items-center gap-1 px-2">
            <Tip label={t("review.stepBack")} shortcut="←">
              <Button size="icon-sm" variant="subtle" onClick={() => step(-1)}>
                <StepBack />
              </Button>
            </Tip>
            <Tip label={playing ? t("review.pause") : t("review.play")} shortcut="Space">
              <Button size="icon-sm" variant="ghost" onClick={togglePlay}>
                {playing ? <Pause /> : <Play />}
              </Button>
            </Tip>
            <Tip label={t("review.stepForward")} shortcut="→">
              <Button size="icon-sm" variant="subtle" onClick={() => step(1)}>
                <StepForward />
              </Button>
            </Tip>
            <span className="ml-1 font-mono text-[11.5px] text-muted tabular">
              <span className="text-foreground">{formatTimecode(time)}</span> / {formatTimecode(duration)}
            </span>
            <div className="flex-1" />
            <Menu>
              <MenuTrigger asChild>
                <Button size="xs" variant="subtle" className="font-mono">
                  {rate}×
                </Button>
              </MenuTrigger>
              <MenuContent align="end" side="top" className="min-w-[120px]">
                {[0.25, 0.5, 1, 1.5, 2].map((r) => (
                  <MenuCheck
                    key={r}
                    checked={rate === r}
                    onSelect={() => {
                      setRate(r);
                      if (videoRef.current) videoRef.current.playbackRate = r;
                    }}
                  >
                    {r}×
                  </MenuCheck>
                ))}
              </MenuContent>
            </Menu>
            <Tip label={t("review.loop")}>
              <Button size="icon-sm" variant={loop ? "secondary" : "subtle"} onClick={() => setLoop((v) => !v)}>
                <Repeat />
              </Button>
            </Tip>
            <Tip label={muted ? t("review.unmute") : t("review.mute")} shortcut="M">
              <Button size="icon-sm" variant="subtle" onClick={() => setMuted((v) => !v)}>
                {muted ? <VolumeX /> : <Volume2 />}
              </Button>
            </Tip>
          </div>
        </div>
      )}

      <NotesList
        notes={sorted}
        numbers={numbers}
        selectedId={selectedId}
        compact={compact}
        sending={sending}
        onSelect={(a) => {
          setSelectedId(a.id);
          if (a.time != null) {
            videoRef.current?.pause();
            seek(a.time);
          }
        }}
        onEdit={(a) => {
          setSelectedId(a.id);
          setEditingId(a.id);
          if (a.time != null) seek(a.time);
        }}
        onResolve={(a) => update(a.id, { status: a.status === "resolved" ? "open" : "resolved" })}
        onDelete={(a) => remove(a.id)}
        onSend={(a) => void send([a.id])}
      />
    </div>
  );
}

function SafeZone() {
  const { t } = useTranslation();
  const zone = "absolute border-dashed border-white/50 bg-[rgba(255,61,90,0.18)]";
  return (
    <div className="absolute inset-0">
      <div className={cn(zone, "top-0 right-0 left-0 h-[8%] border-b")} />
      <div className={cn(zone, "right-0 bottom-0 left-0 h-[22%] border-t")} />
      <div className={cn(zone, "top-[8%] right-0 bottom-[22%] w-[13%] border-l")} />
      <div className={cn(zone, "top-[8%] bottom-[22%] left-0 w-[5%] border-r")} />
      <span className="absolute bottom-[22.5%] left-[5.5%] rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white/90">
        {t("review.safeZoneLabel")}
      </span>
    </div>
  );
}

function NoteEditor({
  annotation,
  number,
  style,
  onChange,
  onClose,
  onDelete,
}: {
  annotation: Annotation;
  number: number;
  style: React.CSSProperties;
  onChange: (v: string) => void;
  onClose: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const [value, setValue] = React.useState(annotation.comment);
  const commit = () => {
    onChange(value);
    onClose();
  };
  return (
    <div
      className="absolute z-10 rounded-lg border border-border bg-surface p-2 shadow-lg"
      style={style}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="mb-1.5 flex items-center gap-2 text-[11.5px] text-muted">
        <span className="flex size-4 items-center justify-center rounded-full text-[10px] font-semibold text-white" style={{ backgroundColor: annotation.color }}>
          {number}
        </span>
        {timeLabel(annotation) || t("review.imageNote")}
      </div>
      <Textarea
        autoFocus
        rows={3}
        value={value}
        placeholder={t("review.commentPlaceholder")}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            commit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            if (!annotation.comment && !value) onDelete();
            else onClose();
          }
        }}
        className="text-[12.5px]"
      />
      <div className="mt-1.5 flex items-center justify-between">
        <Button size="xs" variant="subtle" onClick={onDelete}>
          <Trash2 /> {t("common.delete")}
        </Button>
        <div className="flex items-center gap-1.5 text-[10.5px] text-faint">
          <Kbd>Enter</Kbd>
          <Button size="xs" variant="primary" onClick={commit}>
            {t("common.save")}
          </Button>
        </div>
      </div>
    </div>
  );
}

function Timeline({
  time,
  duration,
  annotations,
  numbers,
  shots,
  rangeIn,
  selectedId,
  onSeek,
  onSelect,
}: {
  time: number;
  duration: number;
  annotations: Annotation[];
  numbers: Map<string, number>;
  shots?: ManifestShot[];
  rangeIn: number | null;
  selectedId: string | null;
  onSeek: (t: number) => void;
  onSelect: (a: Annotation) => void;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [hover, setHover] = React.useState<number | null>(null);
  const dragging = React.useRef(false);
  const pct = (v: number) => `${duration > 0 ? Math.min(100, Math.max(0, (v / duration) * 100)) : 0}%`;
  const at = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * duration;
  };

  return (
    <div className="px-3 pt-2.5 pb-1">
      <div
        ref={ref}
        className="relative h-6 cursor-pointer"
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          onSeek(at(e.clientX));
        }}
        onPointerMove={(e) => {
          setHover(at(e.clientX));
          if (dragging.current) onSeek(at(e.clientX));
        }}
        onPointerUp={() => (dragging.current = false)}
        onPointerLeave={() => setHover(null)}
      >
        <div className="absolute top-[15px] right-0 left-0 h-1.5 rounded-full bg-surface-3" />
        <div className="absolute top-[15px] left-0 h-1.5 rounded-full bg-accent/80" style={{ width: pct(time) }} />
        {shots?.slice(1).map((s) => (
          <div key={s.index} className="absolute top-[13px] h-2.5 w-px bg-foreground/30" style={{ left: pct(s.start) }} />
        ))}
        {annotations.map((a) =>
          a.time == null ? null : a.timeEnd != null ? (
            <button
              key={a.id}
              onPointerDown={(e) => {
                e.stopPropagation();
                onSelect(a);
              }}
              className={cn("absolute top-[3px] h-2 rounded-full opacity-85 hover:opacity-100", a.id === selectedId && "ring-2 ring-foreground/50")}
              style={{ left: pct(a.time), width: `calc(${pct(a.timeEnd)} - ${pct(a.time)})`, minWidth: 4, backgroundColor: a.color }}
              title={`${numbers.get(a.id)}. ${a.comment}`}
            />
          ) : (
            <button
              key={a.id}
              onPointerDown={(e) => {
                e.stopPropagation();
                onSelect(a);
              }}
              className={cn(
                "absolute top-0 flex size-3.5 -translate-x-1/2 items-center justify-center rounded-full text-[8px] font-bold text-white ring-1 ring-white/80",
                a.id === selectedId && "scale-125",
              )}
              style={{ left: pct(a.time), backgroundColor: a.color }}
              title={`${numbers.get(a.id)}. ${a.comment}`}
            >
              {numbers.get(a.id)}
            </button>
          ),
        )}
        {rangeIn != null && <div className="absolute top-[11px] h-3.5 w-0.5 bg-warning" style={{ left: pct(rangeIn) }} />}
        <div className="absolute top-[10px] h-4 w-0.5 -translate-x-1/2 rounded bg-foreground" style={{ left: pct(time) }} />
        {hover != null && (
          <div
            className="pointer-events-none absolute -top-6 -translate-x-1/2 rounded bg-foreground px-1.5 py-0.5 font-mono text-[10px] text-background"
            style={{ left: pct(hover) }}
          >
            {formatShortTime(hover)}
          </div>
        )}
      </div>
    </div>
  );
}

function NotesList({
  notes,
  numbers,
  selectedId,
  compact,
  sending,
  onSelect,
  onEdit,
  onResolve,
  onDelete,
  onSend,
}: {
  notes: Annotation[];
  numbers: Map<string, number>;
  selectedId: string | null;
  compact: boolean;
  sending: boolean;
  onSelect: (a: Annotation) => void;
  onEdit: (a: Annotation) => void;
  onResolve: (a: Annotation) => void;
  onDelete: (a: Annotation) => void;
  onSend: (a: Annotation) => void;
}) {
  const { t } = useTranslation();
  if (notes.length === 0) {
    return (
      <div className="shrink-0 border-t border-border px-3 py-2.5 text-[12px] text-faint">
        {t("review.emptyNotes")}
      </div>
    );
  }
  return (
    <div className={cn("shrink-0 overflow-y-auto border-t border-border", compact ? "max-h-40" : "max-h-[30%] min-h-24")}>
      {notes.map((a) => (
        <div
          key={a.id}
          onClick={() => onSelect(a)}
          onDoubleClick={() => onEdit(a)}
          className={cn(
            "group flex items-start gap-2.5 border-b border-border px-3 py-2 transition-colors last:border-b-0 hover:bg-surface-2",
            a.id === selectedId && "bg-surface-2",
          )}
        >
          <span
            className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-white"
            style={{ backgroundColor: a.color }}
          >
            {numbers.get(a.id)}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              {a.time != null && <span className="font-mono text-[11px] text-muted tabular">{timeLabel(a).slice(1)}</span>}
              {a.status === "sent" && <Badge tone="info">{t("review.status.sent")}</Badge>}
              {a.status === "resolved" && <Badge tone="success">{t("review.status.resolved")}</Badge>}
            </div>
            <p className={cn("line-clamp-2 text-[12.5px]", !a.comment && "text-faint italic", a.status === "resolved" && "text-muted line-through")}>
              {a.comment || t("review.noComment")}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
            <Tip label={t("review.sendOne")}>
              <Button size="icon-xs" variant="subtle" disabled={sending} onClick={(e) => (e.stopPropagation(), onSend(a))}>
                <Send />
              </Button>
            </Tip>
            <Tip label={a.status === "resolved" ? t("review.reopen") : t("review.resolve")}>
              <Button size="icon-xs" variant="subtle" onClick={(e) => (e.stopPropagation(), onResolve(a))}>
                <CircleCheck />
              </Button>
            </Tip>
            <Tip label={t("common.delete")}>
              <Button size="icon-xs" variant="subtle" onClick={(e) => (e.stopPropagation(), onDelete(a))}>
                <Trash2 />
              </Button>
            </Tip>
          </div>
        </div>
      ))}
    </div>
  );
}
