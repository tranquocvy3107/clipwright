import { describe, expect, it } from "vitest";
import { emptyThread, reduce, replay, ruleForDenial, type ChatItem } from "./reducer";

const assistant = (items: ChatItem[]) => items.filter((i) => i.kind === "assistant") as Extract<ChatItem, { kind: "assistant" }>[];

describe("agent reducer", () => {
  it("streams text deltas and reconciles with the final assistant message", () => {
    let s = reduce(emptyThread(), { type: "clipwright_user", text: "Xin chào", images: [] });
    expect(s.running).toBe(true);
    s = reduce(s, { type: "stream_event", event: { type: "message_start", message: { id: "m1" } } });
    s = reduce(s, { type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } });
    s = reduce(s, { type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Chào " } } });
    s = reduce(s, { type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "bạn" } } });
    expect(assistant(s.items)[0].blocks[0]).toMatchObject({ kind: "text", text: "Chào bạn", final: false });
    s = reduce(s, { type: "assistant", message: { id: "m1", content: [{ type: "text", text: "Chào bạn!" }] } });
    const blocks = assistant(s.items)[0].blocks;
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ text: "Chào bạn!", final: true });
    s = reduce(s, { type: "result", subtype: "success", is_error: false, total_cost_usd: 0.01, duration_ms: 1200 });
    expect(s.running).toBe(false);
    expect(s.items.at(-1)).toMatchObject({ kind: "result", ok: true, costUsd: 0.01 });
  });

  it("attaches tool results and builds tool input from partial JSON", () => {
    let s = reduce(emptyThread(), { type: "stream_event", event: { type: "message_start", message: { id: "m2" } } });
    s = reduce(s, { type: "stream_event", event: { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "t1", name: "Read" } } });
    s = reduce(s, { type: "stream_event", event: { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '{"file_path":' } } });
    s = reduce(s, { type: "stream_event", event: { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '"a.md"}' } } });
    expect(assistant(s.items)[0].blocks[0]).toMatchObject({ kind: "tool", input: { file_path: "a.md" } });
    s = reduce(s, { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text: "hello" }] }] } });
    expect(assistant(s.items)[0].blocks[0]).toMatchObject({ result: { text: "hello", isError: false } });
  });

  it("replays stored events without stream events", () => {
    const s = replay([
      { type: "clipwright_user", text: "hi", images: [] },
      { type: "assistant", message: { id: "a", content: [{ type: "text", text: "one" }, { type: "tool_use", id: "x", name: "Bash", input: { command: "ls" } }] } },
      { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "x", content: "ok", is_error: true }] } },
      { type: "result", subtype: "success", permission_denials: [{ tool_name: "Bash", tool_input: { command: "magick in.png out.png" } }] },
    ]);
    expect(s.running).toBe(false);
    const a = assistant(s.items)[0];
    expect(a.blocks.map((b) => b.kind)).toEqual(["text", "tool"]);
    expect(a.blocks[1]).toMatchObject({ result: { text: "ok", isError: true } });
    const result = s.items.at(-1);
    expect(result?.kind === "result" && ruleForDenial(result.denials[0])).toBe("Bash(magick *)");
  });

  it("shows the cost of each turn, not the process total", () => {
    let s = reduce(emptyThread(), {
      type: "result",
      subtype: "success",
      total_cost_usd: 0.96,
      model_usage_since_last_result: { opus: { costUSD: 0.15 }, haiku: { costUSD: 0.05 } },
    });
    expect(s.items.at(-1)).toMatchObject({ kind: "result", costUsd: 0.2 });
    s = reduce(s, { type: "result", subtype: "success", total_cost_usd: 1.2, clipwright_cost_usd: 0.24 });
    expect(s.items.at(-1)).toMatchObject({ kind: "result", costUsd: 0.24 });
  });

  it("ignores subagent traffic and reports abnormal exits", () => {
    let s = reduce(emptyThread(), { type: "assistant", parent_tool_use_id: "task1", message: { id: "sub", content: [{ type: "text", text: "inner" }] } });
    expect(s.items).toHaveLength(0);
    s = reduce(s, { type: "clipwright_exit", wasBusy: true, code: 1, stderr: "boom" });
    expect(s.items[0]).toMatchObject({ kind: "notice", tone: "error", code: "exited", detail: "boom" });
  });
});
