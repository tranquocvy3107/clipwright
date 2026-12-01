// Turns Claude Code stream-json events (plus Clipwright's own `clipwright_*` events) into
// chat items. Used both for live events and for replaying a stored transcript.

export type Block =
  | { kind: "text"; text: string; final: boolean }
  | { kind: "thinking"; text: string; final: boolean }
  | {
      kind: "tool";
      id: string;
      name: string;
      input: Record<string, unknown>;
      inputText: string;
      final: boolean;
      result?: { text: string; isError: boolean; images: number };
    };

export interface Denial {
  toolName: string;
  input: Record<string, unknown>;
  /** Why Claude Code refused, when it says (e.g. "A variable in this command can't be checked…"). */
  reason?: string;
}

export type ChatItem =
  | { kind: "user"; id: string; text: string; images: string[]; at?: string }
  | { kind: "assistant"; id: string; blocks: Block[]; streamIndex: Record<number, number> }
  | {
      kind: "result";
      id: string;
      ok: boolean;
      subtype: string;
      text?: string;
      costUsd?: number;
      durationMs?: number;
      turns?: number;
      denials: Denial[];
    }
  | { kind: "notice"; id: string; tone: "info" | "warn" | "error"; code: string; text?: string; detail?: string };

export interface ThreadView {
  items: ChatItem[];
  running: boolean;
  model?: string;
  sessionId?: string;
  skills?: string[];
  mcpServers?: { name: string; status: string }[];
  currentMessageId?: string;
  /** Denial reasons by tool_use_id, from `system/permission_denied` events. */
  denialReasons?: Record<string, string>;
  seq: number;
}

export const emptyThread = (): ThreadView => ({ items: [], running: false, seq: 0 });

type Json = Record<string, unknown>;

const asObj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const asArr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const asStr = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const asNum = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

function nextId(state: ThreadView, prefix: string): [string, number] {
  const seq = state.seq + 1;
  return [`${prefix}-${seq}`, seq];
}

function findAssistant(items: ChatItem[], id: string): number {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === "assistant" && it.id === id) return i;
  }
  return -1;
}

function ensureAssistant(state: ThreadView, id: string): { items: ChatItem[]; index: number } {
  const index = findAssistant(state.items, id);
  if (index >= 0) return { items: state.items.slice(), index };
  const items = [...state.items, { kind: "assistant", id, blocks: [], streamIndex: {} } as ChatItem];
  return { items, index: items.length - 1 };
}

function flattenToolResult(content: unknown): { text: string; images: number } {
  if (typeof content === "string") return { text: content, images: 0 };
  let images = 0;
  const parts: string[] = [];
  for (const part of asArr(content)) {
    const p = asObj(part);
    if (p.type === "text" && typeof p.text === "string") parts.push(p.text);
    else if (p.type === "image") images++;
  }
  return { text: parts.join("\n"), images };
}

/** Cost of one turn. Claude Code's `total_cost_usd` is cumulative for the whole process. */
function turnCost(ev: Json): number | undefined {
  const own = asNum(ev.clipwright_cost_usd);
  if (own !== undefined) return own;
  const since = ev.model_usage_since_last_result;
  if (since && typeof since === "object" && !Array.isArray(since)) {
    return Object.values(since).reduce<number>((sum, m) => sum + (asNum(asObj(m).costUSD) ?? 0), 0);
  }
  return asNum(ev.total_cost_usd);
}

function parseInput(text: string): Record<string, unknown> | undefined {
  if (!text.trim()) return undefined;
  try {
    return asObj(JSON.parse(text));
  } catch {
    return undefined;
  }
}

function applyStreamEvent(state: ThreadView, raw: Json): ThreadView {
  const ev = asObj(raw.event);
  const type = asStr(ev.type);
  if (type === "message_start") {
    const id = asStr(asObj(ev.message).id);
    if (!id) return state;
    const { items } = ensureAssistant(state, id);
    return { ...state, items, currentMessageId: id };
  }
  const msgId = state.currentMessageId;
  if (!msgId) return state;
  const { items, index } = ensureAssistant(state, msgId);
  const item = items[index] as Extract<ChatItem, { kind: "assistant" }>;
  const blocks = item.blocks.slice();
  const streamIndex = { ...item.streamIndex };
  const idx = asNum(ev.index) ?? 0;

  if (type === "content_block_start") {
    const cb = asObj(ev.content_block);
    let block: Block | undefined;
    if (cb.type === "text") block = { kind: "text", text: asStr(cb.text) ?? "", final: false };
    else if (cb.type === "thinking") block = { kind: "thinking", text: asStr(cb.thinking) ?? "", final: false };
    else if (cb.type === "tool_use" || cb.type === "server_tool_use")
      block = { kind: "tool", id: asStr(cb.id) ?? `tool-${idx}`, name: asStr(cb.name) ?? "tool", input: {}, inputText: "", final: false };
    if (!block) return state;
    blocks.push(block);
    streamIndex[idx] = blocks.length - 1;
  } else if (type === "content_block_delta") {
    const at = streamIndex[idx];
    if (at === undefined) return state;
    const delta = asObj(ev.delta);
    const b = blocks[at];
    if (delta.type === "text_delta" && b.kind === "text") blocks[at] = { ...b, text: b.text + (asStr(delta.text) ?? "") };
    else if (delta.type === "thinking_delta" && b.kind === "thinking")
      blocks[at] = { ...b, text: b.text + (asStr(delta.thinking) ?? "") };
    else if (delta.type === "input_json_delta" && b.kind === "tool") {
      const inputText = b.inputText + (asStr(delta.partial_json) ?? "");
      blocks[at] = { ...b, inputText, input: parseInput(inputText) ?? b.input };
    } else return state;
  } else {
    return state;
  }
  items[index] = { ...item, blocks, streamIndex };
  return { ...state, items };
}

function applyAssistant(state: ThreadView, raw: Json): ThreadView {
  const msg = asObj(raw.message);
  const id = asStr(msg.id) ?? `assistant-${state.seq + 1}`;
  const { items, index } = ensureAssistant(state, id);
  const item = items[index] as Extract<ChatItem, { kind: "assistant" }>;
  const blocks = item.blocks.slice();
  for (const part of asArr(msg.content)) {
    const c = asObj(part);
    if (c.type === "text") {
      const text = asStr(c.text) ?? "";
      const at = blocks.findIndex((b) => b.kind === "text" && !b.final);
      if (at >= 0) blocks[at] = { kind: "text", text, final: true };
      else if (text.trim()) blocks.push({ kind: "text", text, final: true });
    } else if (c.type === "thinking") {
      const text = asStr(c.thinking) ?? "";
      const at = blocks.findIndex((b) => b.kind === "thinking" && !b.final);
      if (at >= 0) blocks[at] = { kind: "thinking", text, final: true };
      else if (text.trim()) blocks.push({ kind: "thinking", text, final: true });
    } else if (c.type === "tool_use" || c.type === "server_tool_use") {
      const toolId = asStr(c.id) ?? `tool-${blocks.length}`;
      const at = blocks.findIndex((b) => b.kind === "tool" && b.id === toolId);
      const input = asObj(c.input);
      if (at >= 0) {
        const b = blocks[at] as Extract<Block, { kind: "tool" }>;
        blocks[at] = { ...b, input, final: true };
      } else {
        blocks.push({ kind: "tool", id: toolId, name: asStr(c.name) ?? "tool", input, inputText: "", final: true });
      }
    }
  }
  items[index] = { ...item, blocks };
  return { ...state, items, currentMessageId: id };
}

function applyToolResults(state: ThreadView, raw: Json): ThreadView {
  const msg = asObj(raw.message);
  let items = state.items;
  let changed = false;
  for (const part of asArr(msg.content)) {
    const c = asObj(part);
    if (c.type !== "tool_result") continue;
    const toolId = asStr(c.tool_use_id);
    if (!toolId) continue;
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (it.kind !== "assistant") continue;
      const at = it.blocks.findIndex((b) => b.kind === "tool" && b.id === toolId);
      if (at < 0) continue;
      if (!changed) {
        items = items.slice();
        changed = true;
      }
      const blocks = it.blocks.slice();
      const b = blocks[at] as Extract<Block, { kind: "tool" }>;
      const { text, images } = flattenToolResult(c.content);
      blocks[at] = { ...b, result: { text, images, isError: c.is_error === true } };
      items[i] = { ...it, blocks };
      break;
    }
  }
  return changed ? { ...state, items } : state;
}

/** Error text of a denied tool call, used as the reason when Claude Code sent no explicit one. */
function toolErrorText(items: ChatItem[], toolId: string): string | undefined {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind !== "assistant") continue;
    const b = it.blocks.find((x) => x.kind === "tool" && x.id === toolId);
    if (b?.kind === "tool") return b.result?.isError ? b.result.text.trim() || undefined : undefined;
  }
  return undefined;
}

/**
 * Claude Code also reports API errors (e.g. an expired login) as a synthetic assistant message
 * before the failed `result`. Drop that echo so the error is shown once.
 */
function dropEchoedError(items: ChatItem[], text: string): ChatItem[] {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === "user") break;
    if (it.kind !== "assistant") continue;
    const last = it.blocks.at(-1);
    if (last?.kind !== "text" || last.text.trim() !== text.trim()) break;
    const next = items.slice();
    const blocks = it.blocks.slice(0, -1);
    if (blocks.length) next[i] = { ...it, blocks };
    else next.splice(i, 1);
    return next;
  }
  return items;
}

export function reduce(state: ThreadView, rawEvent: unknown): ThreadView {
  const ev = asObj(rawEvent);
  const type = asStr(ev.type);
  // Ignore subagent internals; only the top-level conversation is shown.
  if (ev.parent_tool_use_id && (type === "assistant" || type === "user" || type === "stream_event")) return state;

  switch (type) {
    case "clipwright_user": {
      const [id, seq] = nextId(state, "user");
      const item: ChatItem = {
        kind: "user",
        id,
        text: asStr(ev.text) ?? "",
        images: asArr(ev.images).filter((x): x is string => typeof x === "string"),
        at: asStr(ev.at),
      };
      return { ...state, seq, running: true, items: [...state.items, item] };
    }
    case "clipwright_status": {
      // Also sent when Claude Code starts a turn by itself, e.g. after a background render ends.
      const running = ev.state === "running";
      return running === state.running ? state : { ...state, running };
    }
    case "stream_event":
      return applyStreamEvent(state, ev);
    case "assistant":
      return applyAssistant(state, ev);
    case "user":
      return applyToolResults(state, ev);
    case "system": {
      const subtype = asStr(ev.subtype);
      if (subtype === "init") {
        return {
          ...state,
          model: asStr(ev.model) ?? state.model,
          sessionId: asStr(ev.session_id) ?? state.sessionId,
          skills: asArr(ev.skills).filter((s): s is string => typeof s === "string"),
          mcpServers: asArr(ev.mcp_servers).map((s) => {
            const o = asObj(s);
            return { name: asStr(o.name) ?? "?", status: asStr(o.status) ?? "?" };
          }),
        };
      }
      if (subtype === "compact_boundary") {
        const [id, seq] = nextId(state, "notice");
        return { ...state, seq, items: [...state.items, { kind: "notice", id, tone: "info", code: "compacted" }] };
      }
      if (subtype === "permission_denied") {
        const toolId = asStr(ev.tool_use_id);
        const reason = asStr(ev.decision_reason) ?? asStr(ev.message);
        if (!toolId || !reason) return state;
        return { ...state, denialReasons: { ...state.denialReasons, [toolId]: reason } };
      }
      return state;
    }
    case "result": {
      // A turn ended with Stop: Claude Code reports it as an error, but it is the user's choice.
      if (ev.clipwright_interrupted === true) {
        const [id, seq] = nextId(state, "notice");
        return {
          ...state,
          seq,
          running: false,
          currentMessageId: undefined,
          items: [...state.items, { kind: "notice", id, tone: "info", code: "interrupted" }],
        };
      }
      const [id, seq] = nextId(state, "result");
      const isError = ev.is_error === true;
      const errors = asArr(ev.errors).filter((x): x is string => typeof x === "string");
      const text = isError ? (asStr(ev.result) ?? errors.join("\n")) : undefined;
      const item: ChatItem = {
        kind: "result",
        id,
        ok: !isError,
        subtype: asStr(ev.subtype) ?? "success",
        text,
        costUsd: turnCost(ev),
        durationMs: asNum(ev.duration_ms),
        turns: asNum(ev.num_turns),
        denials: asArr(ev.permission_denials).map((d) => {
          const o = asObj(d);
          const toolId = asStr(o.tool_use_id);
          const reason = toolId ? (state.denialReasons?.[toolId] ?? toolErrorText(state.items, toolId)) : undefined;
          return { toolName: asStr(o.tool_name) ?? "?", input: asObj(o.tool_input), ...(reason ? { reason } : {}) };
        }),
      };
      const items = [...(text ? dropEchoedError(state.items, text) : state.items), item];
      // Point the user at the fix when Claude Code is not logged in.
      if (isError && /authenticat|oauth|log ?in|api key|credential/i.test(item.kind === "result" ? (item.text ?? "") : "")) {
        items.push({ kind: "notice", id: `notice-auth-${seq}`, tone: "warn", code: "auth" });
      }
      return { ...state, seq, running: false, currentMessageId: undefined, items };
    }
    case "clipwright_interrupted": {
      const [id, seq] = nextId(state, "notice");
      return { ...state, seq, running: false, items: [...state.items, { kind: "notice", id, tone: "info", code: "interrupted" }] };
    }
    case "clipwright_exit": {
      if (ev.wasBusy !== true) return { ...state, running: false };
      const [id, seq] = nextId(state, "notice");
      const code = ev.code == null ? "?" : String(ev.code);
      return {
        ...state,
        seq,
        running: false,
        items: [...state.items, { kind: "notice", id, tone: "error", code: "exited", text: code, detail: asStr(ev.stderr) }],
      };
    }
    case "clipwright_error": {
      const [id, seq] = nextId(state, "notice");
      return {
        ...state,
        seq,
        running: false,
        items: [...state.items, { kind: "notice", id, tone: "error", code: "error", text: asStr(ev.message) }],
      };
    }
    default:
      return state;
  }
}

export function replay(events: unknown[]): ThreadView {
  const state = events.reduce<ThreadView>((s, e) => reduce(s, e), emptyThread());
  // A stored transcript is never "running" unless the live process says so.
  return { ...state, running: false };
}

/**
 * True when a Bash command uses shell logic (variables, substitution, loops, subshells, command
 * chains or pipes). Claude Code cannot check such commands against a prefix rule up front, so no
 * `Bash(<cmd> *)` rule would let them run.
 */
export function usesShellLogic(command: string): boolean {
  // Single-quoted text is literal; double-quoted text still expands `$` and backticks.
  let plain = "";
  let expanding = "";
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (quote) {
      if (c === quote) quote = null;
      else if (quote === '"' && c === "\\") i++; // escaped character is literal
      else if (quote === '"') expanding += c;
      continue;
    }
    if (c === "\\") {
      i++; // escaped character outside quotes is literal
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      continue;
    }
    plain += c;
    expanding += c;
  }
  if (/[$`]/.test(expanding)) return true;
  if (/&&|\|\||[;|\n]|[<>]\(/.test(plain)) return true;
  return /^\s*(\(|\{|(for|while|until|if|case|select|function)\b|[A-Za-z_][A-Za-z0-9_]*=)/.test(plain);
}

/**
 * Suggests a narrow permission rule for a denied tool call, e.g. `Bash(magick *)`, or null when
 * no rule would help: the command uses shell logic, or the rule is already allowed (then the
 * denial has another reason, shown next to it).
 */
export function ruleForDenial(d: Denial, allowed: ReadonlySet<string> = new Set()): string | null {
  let rule = d.toolName;
  if (d.toolName === "Bash") {
    const cmd = typeof d.input.command === "string" ? d.input.command.trim() : "";
    if (!cmd || usesShellLogic(cmd)) return null;
    const first = cmd.split(/\s+/)[0];
    if (!first || /["'\\]/.test(first)) return null;
    rule = `Bash(${first} *)`;
  }
  return allowed.has(rule) || allowed.has(d.toolName) ? null : rule;
}
