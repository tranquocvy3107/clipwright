import { beforeEach, describe, expect, it, vi } from "vitest";

// Transcript replays resolve only when a test says so, to put live events in between.
const mock = vi.hoisted(() => ({ events: {} as Record<string, unknown[]>, pending: [] as Array<() => void> }));
vi.mock("@/lib/api", () => ({
  api: {
    agentThreadEvents: (id: string) => new Promise<unknown[]>((resolve) => mock.pending.push(() => resolve(mock.events[id] ?? []))),
  },
}));

import { useAgent } from "./agent";

const apply = (id: string, event: unknown) => useAgent.getState().apply(id, event);
const state = (id: string) => ({ busy: useAgent.getState().busy[id] ?? false, running: useAgent.getState().threads[id]?.running ?? false });
const result = { type: "result", subtype: "success", is_error: false };
const turnStart = { type: "stream_event", event: { type: "message_start", message: { id: "m2" } } };

describe("agent store", () => {
  beforeEach(() => {
    useAgent.setState({ threads: {}, loaded: {}, busy: {} });
    mock.events = {};
    mock.pending = [];
  });

  it("marks a turn Claude Code starts by itself as busy until its result", () => {
    useAgent.getState().markNew("t");
    apply("t", { type: "clipwright_user", text: "Dựng video", images: [] });
    expect(state("t")).toEqual({ busy: true, running: true });
    apply("t", result);
    apply("t", { type: "system", subtype: "task_notification", task_id: "b1", status: "completed" });
    expect(state("t")).toEqual({ busy: false, running: false });
    apply("t", { type: "clipwright_status", state: "running" });
    expect(state("t")).toEqual({ busy: true, running: true });
    apply("t", turnStart);
    expect(state("t")).toEqual({ busy: true, running: true });
    apply("t", result);
    expect(state("t")).toEqual({ busy: false, running: false });
  });

  it("counts a thread that is not open, and keeps what the backend reported", () => {
    apply("closed", { type: "clipwright_status", state: "running" });
    expect(state("closed").busy).toBe(true);
    // After a window reload `agent_status` says the thread is working; its next event keeps that.
    useAgent.getState().setBusy("reloaded", true);
    apply("reloaded", turnStart);
    expect(state("reloaded")).toEqual({ busy: true, running: true });
  });

  it("applies a turn that starts or ends while the transcript is loading", async () => {
    mock.events.a = [{ type: "clipwright_user", text: "hi", images: [] }, result];
    const loadA = useAgent.getState().load("a");
    apply("a", { type: "clipwright_status", state: "running" });
    mock.pending.shift()!();
    await loadA;
    expect(state("a")).toEqual({ busy: true, running: true });

    mock.events.b = [{ type: "clipwright_user", text: "hi", images: [] }];
    useAgent.getState().setBusy("b", true);
    const loadB = useAgent.getState().load("b");
    apply("b", result);
    mock.pending.shift()!();
    await loadB;
    expect(state("b")).toEqual({ busy: false, running: false });
  });

  it("Stop clears the running state of the open thread", () => {
    useAgent.getState().markNew("s");
    apply("s", { type: "clipwright_status", state: "running" });
    useAgent.getState().setBusy("s", false);
    expect(state("s")).toEqual({ busy: false, running: false });
  });
});
