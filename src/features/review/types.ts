export type Tool = "select" | "pin" | "rect" | "ellipse" | "arrow" | "pen";

export type Shape =
  | { type: "pin"; x: number; y: number }
  | { type: "rect"; x: number; y: number; w: number; h: number }
  | { type: "ellipse"; x: number; y: number; w: number; h: number }
  | { type: "arrow"; x1: number; y1: number; x2: number; y2: number }
  | { type: "pen"; points: [number, number][] }
  | { type: "none" };

export type AnnotationStatus = "open" | "sent" | "resolved";

/** A review note. Coordinates are normalized to the media frame (0–1, origin top-left). */
export interface Annotation {
  id: string;
  /** Seconds into the video; null for still images. */
  time: number | null;
  /** End of a time range (range notes), otherwise null. */
  timeEnd: number | null;
  shape: Shape;
  color: string;
  comment: string;
  status: AnnotationStatus;
  createdAt: string;
  sentAt?: string;
}

export const COLORS = ["#ff4d4f", "#ffb020", "#2fd47a", "#3d9bff", "#b56cff"] as const;
