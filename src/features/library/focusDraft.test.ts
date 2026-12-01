import { beforeEach, describe, expect, it } from "vitest";
import { draftKey, savedDraft, toggled, useFocusDrafts } from "./focusDraft";

describe("focus drafts", () => {
  beforeEach(() => useFocusDrafts.setState({ drafts: {} }));

  it("keeps every tick when several land before the picker re-renders", () => {
    const key = draftKey("C:/ws", "v1");
    // Every handler of one render holds the same base draft; the old picker computed the next
    // list from that copy, so only the last of several quick ticks survived.
    const base = savedDraft(null);
    const { update } = useFocusDrafts.getState();
    for (const id of ["s1", "s2", "s3"]) update(key, base, (d) => ({ ...d, picked: toggled(d.picked, id) }));
    for (const area of ["hook", "pacing"]) update(key, base, (d) => ({ ...d, areas: toggled(d.areas, area) }));
    expect(useFocusDrafts.getState().drafts[key]).toEqual({ areas: ["hook", "pacing"], picked: ["s1", "s2", "s3"], note: "" });
    update(key, base, (d) => ({ ...d, picked: toggled(d.picked, "s2") }));
    expect(useFocusDrafts.getState().drafts[key].picked).toEqual(["s1", "s3"]);
  });

  it("starts from the saved focus and keeps one draft per video", () => {
    const saved = savedDraft({ areas: ["cta"], note: "giữ CTA", at: "2026-12-01T00:00:00Z" });
    expect(saved).toEqual({ areas: ["cta"], picked: [], note: "giữ CTA" });
    const a = draftKey("C:/ws", "a");
    useFocusDrafts.getState().update(a, saved, (d) => ({ ...d, areas: toggled(d.areas, "hook") }));
    expect(useFocusDrafts.getState().drafts[a].areas).toEqual(["cta", "hook"]);
    expect(useFocusDrafts.getState().drafts[draftKey("C:/ws", "b")]).toBeUndefined();
    expect(draftKey("C:/other", "a")).not.toBe(a);
  });
});
