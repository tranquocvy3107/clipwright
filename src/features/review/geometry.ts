import type { Annotation, Shape } from "./types";

const round = (v: number) => Math.round(v * 1000) / 1000;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Builds a rect/ellipse shape from two drag points, regardless of drag direction. */
export function boxFrom(type: "rect" | "ellipse", x1: number, y1: number, x2: number, y2: number): Shape {
  const x = clamp01(Math.min(x1, x2));
  const y = clamp01(Math.min(y1, y2));
  return { type, x: round(x), y: round(y), w: round(clamp01(Math.max(x1, x2)) - x), h: round(clamp01(Math.max(y1, y2)) - y) };
}

/** Drops points closer than `minDist` to keep freehand paths small. */
export function simplify(points: [number, number][], minDist = 0.004): [number, number][] {
  if (points.length < 3) return points.map(([x, y]) => [round(x), round(y)]);
  const out: [number, number][] = [points[0]];
  for (const p of points.slice(1, -1)) {
    const last = out[out.length - 1];
    if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= minDist) out.push(p);
  }
  out.push(points[points.length - 1]);
  return out.map(([x, y]) => [round(x), round(y)]);
}

export function bounds(shape: Shape): { x: number; y: number; w: number; h: number } | null {
  switch (shape.type) {
    case "pin":
      return { x: shape.x, y: shape.y, w: 0, h: 0 };
    case "rect":
    case "ellipse":
      return { x: shape.x, y: shape.y, w: shape.w, h: shape.h };
    case "arrow":
      return {
        x: Math.min(shape.x1, shape.x2),
        y: Math.min(shape.y1, shape.y2),
        w: Math.abs(shape.x2 - shape.x1),
        h: Math.abs(shape.y2 - shape.y1),
      };
    case "pen": {
      if (shape.points.length === 0) return null;
      const xs = shape.points.map((p) => p[0]);
      const ys = shape.points.map((p) => p[1]);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
    }
    default:
      return null;
  }
}

export function isTooSmall(shape: Shape): boolean {
  if (shape.type === "rect" || shape.type === "ellipse") return shape.w < 0.008 || shape.h < 0.008;
  if (shape.type === "arrow") return Math.hypot(shape.x2 - shape.x1, shape.y2 - shape.y1) < 0.015;
  if (shape.type === "pen") return shape.points.length < 2;
  return false;
}

export type Zone = "topLeft" | "top" | "topRight" | "left" | "center" | "right" | "bottomLeft" | "bottom" | "bottomRight";

/** 3×3 zone containing the shape's center. */
export function zoneOf(shape: Shape): Zone | null {
  const b = bounds(shape);
  if (!b) return null;
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const col = cx < 1 / 3 ? 0 : cx < 2 / 3 ? 1 : 2;
  const row = cy < 1 / 3 ? 0 : cy < 2 / 3 ? 1 : 2;
  const zones: Zone[][] = [
    ["topLeft", "top", "topRight"],
    ["left", "center", "right"],
    ["bottomLeft", "bottom", "bottomRight"],
  ];
  return zones[row][col];
}

const f = (v: number) => v.toFixed(2);

/** Machine-readable coordinates appended to the prompt line. */
export function coords(shape: Shape): string {
  switch (shape.type) {
    case "pin":
      return `(${f(shape.x)}, ${f(shape.y)})`;
    case "rect":
    case "ellipse":
      return `x=${f(shape.x)} y=${f(shape.y)} w=${f(shape.w)} h=${f(shape.h)}`;
    case "arrow":
      return `(${f(shape.x1)}, ${f(shape.y1)}) → (${f(shape.x2)}, ${f(shape.y2)})`;
    case "pen": {
      const b = bounds(shape);
      return b ? `x=${f(b.x)} y=${f(b.y)} w=${f(b.w)} h=${f(b.h)}` : "";
    }
    default:
      return "";
  }
}

/** Notes sorted by time (images: creation order); index + 1 is the label shown to users. */
export function sortAnnotations(list: Annotation[]): Annotation[] {
  return [...list].sort((a, b) => (a.time ?? 0) - (b.time ?? 0) || a.createdAt.localeCompare(b.createdAt));
}

export function isVisibleAt(a: Annotation, t: number, window = 0.12): boolean {
  if (a.time == null) return true;
  if (a.timeEnd != null) return t >= a.time - window && t <= a.timeEnd + window;
  return Math.abs(t - a.time) <= window;
}

export function penPath(points: [number, number][]): string {
  if (points.length === 0) return "";
  return points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x} ${y}`).join(" ");
}
