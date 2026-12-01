import { describe, expect, it } from "vitest";
import { emptyThread, reduce, replay, ruleForDenial, usesShellLogic, type ChatItem, type Denial } from "./reducer";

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

  it("shows a stopped turn as stopped, keeping the partial reply", () => {
    let s = reduce(emptyThread(), { type: "clipwright_user", text: "Đếm tới 400", images: [] });
    s = reduce(s, { type: "stream_event", event: { type: "message_start", message: { id: "m3" } } });
    s = reduce(s, { type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } });
    s = reduce(s, { type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "1\n2\n3" } } });
    s = reduce(s, { type: "assistant", message: { id: "m3", content: [{ type: "text", text: "1\n2\n3" }] } });
    s = reduce(s, { type: "user", message: { content: [{ type: "text", text: "[Request interrupted by user]" }] } });
    s = reduce(s, { type: "result", subtype: "error_during_execution", is_error: true, result: "", clipwright_interrupted: true });
    expect(s.running).toBe(false);
    expect(assistant(s.items)).toHaveLength(1);
    expect(assistant(s.items)[0].blocks[0]).toMatchObject({ kind: "text", text: "1\n2\n3", final: true });
    expect(s.items.at(-1)).toMatchObject({ kind: "notice", code: "interrupted" });
    expect(s.items.some((i) => i.kind === "result")).toBe(false);
  });

  it("shows an API error once", () => {
    const error = "Failed to authenticate: OAuth session expired and could not be refreshed";
    const s = replay([
      { type: "clipwright_user", text: "Phân tích", images: [] },
      { type: "assistant", error: "authentication_failed", is_api_error_message: true, message: { id: "x", content: [{ type: "text", text: error }] } },
      { type: "result", subtype: "success", is_error: true, result: error },
    ]);
    expect(assistant(s.items)).toHaveLength(0);
    expect(s.items.filter((i) => i.kind === "result")).toMatchObject([{ ok: false, text: error }]);
    expect(s.items.filter((i) => i.kind === "notice")).toMatchObject([{ code: "auth" }]);
  });

  it("attaches Claude Code's denial reasons", () => {
    const loop = "for t in 0 3; do ffmpeg -ss $t -i a.mp4 -frames:v 1 f$t.png; done";
    const s = replay([
      { type: "assistant", message: { id: "a", content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: loop } }, { type: "tool_use", id: "t2", name: "Write", input: { file_path: "C:/x.md" } }] } },
      { type: "system", subtype: "permission_denied", tool_use_id: "t1", decision_reason: "A variable in this command can't be checked before it runs" },
      { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t2", content: "Write outside the workspace was denied", is_error: true }] } },
      {
        type: "result",
        subtype: "success",
        permission_denials: [
          { tool_name: "Bash", tool_use_id: "t1", tool_input: { command: loop } },
          { tool_name: "Write", tool_use_id: "t2", tool_input: { file_path: "C:/x.md" } },
        ],
      },
    ]);
    const result = s.items.at(-1);
    expect(result?.kind === "result" && result.denials).toEqual([
      { toolName: "Bash", input: { command: loop }, reason: "A variable in this command can't be checked before it runs" },
      { toolName: "Write", input: { file_path: "C:/x.md" }, reason: "Write outside the workspace was denied" },
    ]);
  });

  it("offers a rule only for plain commands that are not already allowed", () => {
    const bash = (command: string): Denial => ({ toolName: "Bash", input: { command } });
    const allowed = new Set(["Read", "Write", "Bash(ffmpeg *)", "Bash(echo *)"]);
    expect(ruleForDenial(bash("magick in.png -resize 50% out.png"), allowed)).toBe("Bash(magick *)");
    expect(ruleForDenial(bash("awk '{print $1}' list.txt"), allowed)).toBe("Bash(awk *)");
    expect(ruleForDenial(bash('grep "a;b|c" notes.txt'), allowed)).toBe("Bash(grep *)");
    expect(ruleForDenial(bash("ffmpeg -i in.mp4 out.png"), allowed)).toBeNull();
    expect(ruleForDenial(bash('echo "price \\$5"'), allowed)).toBeNull();
    expect(ruleForDenial(bash('"C:/Program Files/x.exe" --help'), allowed)).toBeNull();
    expect(ruleForDenial({ toolName: "Write", input: { file_path: "C:/x.md" } }, allowed)).toBeNull();
    expect(ruleForDenial({ toolName: "mcp__effectcraft__render", input: {} }, allowed)).toBe("mcp__effectcraft__render");
    expect(ruleForDenial(bash("magick a.png b.png"), new Set(["Bash"]))).toBeNull();
    for (const cmd of [
      "for t in 1 2; do echo $t; done",
      "mkdir -p review && ffmpeg -ss 1 -i a.mp4 f.png",
      "ffmpeg -i a.mp4 -f null - 2>&1 | grep bbox",
      "cd projects; ls",
      "echo $(date)",
      "echo `date`",
      'ffmpeg -ss "$t" -i a.mp4 f.png',
      "(cd x && ls)",
      "FOO=1 node build.js",
      "diff <(sort a) <(sort b)",
      "while true\ndo sleep 1\ndone",
    ]) {
      expect(usesShellLogic(cmd), cmd).toBe(true);
      expect(ruleForDenial(bash(cmd)), cmd).toBeNull();
    }
    expect(usesShellLogic("ffmpeg -i a.mp4 -vf \"scale=768:-2\" out.png 2>&1")).toBe(false);
    expect(usesShellLogic('echo "price \\$5"')).toBe(false);
  });

  it("shows a turn Claude Code starts by itself as running until its result", () => {
    // Recorded order: the turn ends while a render runs in the background; when the render
    // finishes Claude Code reports it and starts a new turn without a user message.
    let s = reduce(emptyThread(), { type: "clipwright_user", text: "Dựng video", images: [] });
    s = reduce(s, { type: "assistant", message: { id: "a1", content: [{ type: "text", text: "Đang render nền." }] } });
    s = reduce(s, { type: "result", subtype: "success", is_error: false, clipwright_cost_usd: 0.5 });
    for (const idle of [
      { type: "system", subtype: "task_summary", detail: null },
      { type: "system", subtype: "task_updated", task_id: "b1", patch: { status: "completed" } },
      { type: "system", subtype: "task_notification", task_id: "b1", status: "completed", summary: "Background command finished" },
      { type: "system", subtype: "background_tasks_changed", tasks: [] },
    ]) {
      s = reduce(s, idle);
      expect(s.running, idle.subtype).toBe(false);
    }
    const before = s;
    s = reduce(s, { type: "clipwright_status", state: "running" });
    expect(s.running).toBe(true);
    expect(reduce(s, { type: "clipwright_status", state: "running" })).toBe(s);
    s = reduce(s, { type: "system", subtype: "init", model: "claude-opus-5-5", session_id: "x" });
    s = reduce(s, { type: "stream_event", event: { type: "message_start", message: { id: "a2" } } });
    s = reduce(s, { type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } });
    s = reduce(s, { type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Render xong" } } });
    expect(s.running).toBe(true);
    expect(assistant(s.items).at(-1)?.blocks[0]).toMatchObject({ text: "Render xong" });
    s = reduce(s, { type: "assistant", message: { id: "a2", content: [{ type: "text", text: "Render xong, đã ghép âm thanh." }] } });
    s = reduce(s, { type: "result", subtype: "success", is_error: false, clipwright_cost_usd: 0.1 });
    expect(s.running).toBe(false);
    expect(s.items.slice(before.items.length).map((i) => i.kind)).toEqual(["assistant", "result"]);
    expect(s.items.at(-1)).toMatchObject({ kind: "result", ok: true, costUsd: 0.1 });
  });

  it("ignores subagent traffic and reports abnormal exits", () => {
    let s = reduce(emptyThread(), { type: "assistant", parent_tool_use_id: "task1", message: { id: "sub", content: [{ type: "text", text: "inner" }] } });
    expect(s.items).toHaveLength(0);
    s = reduce(s, { type: "clipwright_exit", wasBusy: true, code: 1, stderr: "boom" });
    expect(s.items[0]).toMatchObject({ kind: "notice", tone: "error", code: "exited", detail: "boom" });
  });
});
