import { describe, expect, it } from "vitest";
import { boxFrom, coords, isTooSmall, isVisibleAt, simplify, sortAnnotations, zoneOf } from "./geometry";
import type { Annotation } from "./types";

const note = (p: Partial<Annotation>): Annotation => ({
  id: "x",
  time: 0,
  timeEnd: null,
  shape: { type: "none" },
  color: "#fff",
  comment: "",
  status: "open",
  createdAt: "2026-01-01T00:00:00Z",
  ...p,
});

describe("review geometry", () => {
  it("normalizes boxes dragged in any direction", () => {
    expect(boxFrom("rect", 0.6, 0.8, 0.2, 0.1)).toEqual({ type: "rect", x: 0.2, y: 0.1, w: 0.4, h: 0.7 });
    expect(boxFrom("rect", -0.2, 0.5, 0.3, 1.4)).toEqual({ type: "rect", x: 0, y: 0.5, w: 0.3, h: 0.5 });
  });

  it("describes zones and coordinates", () => {
    expect(zoneOf({ type: "pin", x: 0.1, y: 0.1 })).toBe("topLeft");
    expect(zoneOf({ type: "rect", x: 0.4, y: 0.4, w: 0.2, h: 0.2 })).toBe("center");
    expect(zoneOf({ type: "pin", x: 0.9, y: 0.95 })).toBe("bottomRight");
    expect(coords({ type: "rect", x: 0.1, y: 0.2, w: 0.3, h: 0.4 })).toBe("x=0.10 y=0.20 w=0.30 h=0.40");
  });

  it("filters tiny shapes and simplifies pen strokes", () => {
    expect(isTooSmall({ type: "rect", x: 0, y: 0, w: 0.001, h: 0.5 })).toBe(true);
    expect(isTooSmall({ type: "arrow", x1: 0, y1: 0, x2: 0.5, y2: 0.5 })).toBe(false);
    const pts: [number, number][] = [[0, 0], [0.001, 0], [0.002, 0], [0.5, 0.5]];
    expect(simplify(pts)).toEqual([[0, 0], [0.5, 0.5]]);
  });

  it("shows notes near their time and keeps ranges visible", () => {
    expect(isVisibleAt(note({ time: 3 }), 3.05)).toBe(true);
    expect(isVisibleAt(note({ time: 3 }), 3.5)).toBe(false);
    expect(isVisibleAt(note({ time: 2, timeEnd: 6 }), 4)).toBe(true);
    expect(isVisibleAt(note({ time: null }), 99)).toBe(true);
  });

  it("sorts by time", () => {
    const sorted = sortAnnotations([note({ id: "b", time: 5 }), note({ id: "a", time: 1 })]);
    expect(sorted.map((n) => n.id)).toEqual(["a", "b"]);
  });
});
