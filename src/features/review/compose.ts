import i18n from "@/lib/i18n";
import { formatShortTime } from "@/lib/utils";
import type { MediaInfo } from "@/lib/types";
import { bounds, coords, penPath, sortAnnotations, zoneOf } from "./geometry";
import type { Annotation } from "./types";

export function timeLabel(a: Annotation): string {
  if (a.time == null) return "";
  if (a.timeEnd != null) return `@${formatShortTime(a.time)}–${formatShortTime(a.timeEnd)}`;
  return `@${formatShortTime(a.time)}`;
}

export function describeShape(a: Annotation): string {
  const t = i18n.t.bind(i18n);
  if (a.shape.type === "none") return a.timeEnd != null ? t("review.shapes.range") : t("review.shapes.frame");
  const zone = zoneOf(a.shape);
  const where = zone ? t(`review.zones.${zone}`) : "";
  return `${t(`review.shapes.${a.shape.type}`)} ${coords(a.shape)}${where ? ` (${where})` : ""}`;
}

/** Builds the text the agent receives for a set of review notes. */
export function composeReviewText(opts: {
  path: string;
  media?: MediaInfo | null;
  notes: { annotation: Annotation; number: number; image?: number }[];
  extra?: string;
  purpose?: "fix" | "learn";
}): string {
  const t = i18n.t.bind(i18n);
  const learn = opts.purpose === "learn";
  const header = [`${learn ? t("review.prompt.learnTag") : "[Review]"} ${opts.path}`];
  if (opts.media && opts.media.width) {
    header[0] += ` (${opts.media.width}×${opts.media.height}${opts.media.duration ? `, ${opts.media.duration.toFixed(1)}s` : ""})`;
  }
  const lines = opts.notes.map(({ annotation: a, number, image }) => {
    const when = timeLabel(a);
    const img = image ? ` [${t("review.prompt.image", { n: image })}]` : "";
    return `${number}. ${when ? `${when} — ` : ""}${describeShape(a)}: "${a.comment.trim() || t("review.prompt.noComment")}"${img}`;
  });
  return [
    header[0],
    t("review.prompt.header"),
    ...lines,
    opts.extra?.trim() ? `\n${opts.extra.trim()}` : "",
    "",
    learn ? t("review.prompt.footerLearn") : t("review.prompt.footer"),
  ]
    .filter((l, i, arr) => !(l === "" && arr[i - 1] === ""))
    .join("\n");
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image failed to load"));
    img.src = src;
  });
}

/** Draws a note on top of a frame (base64 JPEG) and returns a new base64 JPEG. */
export async function compositeNote(frameBase64: string, a: Annotation, number: number): Promise<string> {
  const img = await loadImage(`data:image/jpeg;base64,${frameBase64}`);
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) return frameBase64;
  ctx.drawImage(img, 0, 0);
  const W = canvas.width;
  const H = canvas.height;
  const lw = Math.max(3, Math.round(Math.min(W, H) * 0.006));
  ctx.strokeStyle = a.color;
  ctx.fillStyle = a.color;
  ctx.lineWidth = lw;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = lw * 1.5;
  const s = a.shape;
  if (s.type === "rect") ctx.strokeRect(s.x * W, s.y * H, s.w * W, s.h * H);
  else if (s.type === "ellipse") {
    ctx.beginPath();
    ctx.ellipse((s.x + s.w / 2) * W, (s.y + s.h / 2) * H, (s.w / 2) * W, (s.h / 2) * H, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (s.type === "arrow") {
    const [x1, y1, x2, y2] = [s.x1 * W, s.y1 * H, s.x2 * W, s.y2 * H];
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const head = lw * 5;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - head * Math.cos(angle - 0.45), y2 - head * Math.sin(angle - 0.45));
    ctx.lineTo(x2 - head * Math.cos(angle + 0.45), y2 - head * Math.sin(angle + 0.45));
    ctx.closePath();
    ctx.fill();
  } else if (s.type === "pen") {
    const path = new Path2D(penPath(s.points.map(([x, y]) => [x * W, y * H])));
    ctx.stroke(path);
  }
  // Number badge so the image matches the note list.
  const b = bounds(s);
  const r = Math.max(14, Math.round(Math.min(W, H) * 0.026));
  const cx = b ? Math.min(W - r - 2, Math.max(r + 2, (b.x + (s.type === "pin" ? 0 : b.w)) * W)) : r + 8;
  const cy = b ? Math.min(H - r - 2, Math.max(r + 2, b.y * H)) : r + 8;
  ctx.shadowBlur = lw * 2;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#ffffff";
  ctx.font = `700 ${Math.round(r * 1.1)}px Inter Variable, Segoe UI, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(number), cx, cy + 1);
  return canvas.toDataURL("image/jpeg", 0.88).split(",")[1] ?? frameBase64;
}

export function numberedNotes(list: Annotation[]): Map<string, number> {
  return new Map(sortAnnotations(list).map((a, i) => [a.id, i + 1]));
}
