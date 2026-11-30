import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Brain,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  FileText,
  Globe,
  ListChecks,
  LoaderCircle,
  Pencil,
  Search,
  ShieldAlert,
  Sparkles,
  SquareTerminal,
  Users,
  Wrench,
} from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { MarkdownView } from "@/components/editor/MarkdownView";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/api";
import { mediaUrl } from "@/lib/paths";
import { cn, formatCost } from "@/lib/utils";
import { useApp } from "@/stores/app";
import { ruleForDenial, type Block, type ChatItem, type Denial, type ThreadView } from "./reducer";

export function MessageList({
  view,
  running,
  empty,
  onSend,
}: {
  view: ThreadView | undefined;
  running: boolean;
  empty: React.ReactNode;
  onSend: (text: string) => Promise<void>;
}) {
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const stick = React.useRef(true);
  const items = view?.items ?? [];

  React.useEffect(() => {
    const el = scrollRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  });

  if (items.length === 0 && !running) {
    return <div className="min-h-0 flex-1 overflow-y-auto">{empty}</div>;
  }

  return (
    <div
      ref={scrollRef}
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
      }}
      className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3.5 py-4"
    >
      {items.map((item) => (
        <Item key={item.id} item={item} onSend={onSend} running={running} />
      ))}
      {running && items.at(-1)?.kind !== "assistant" && <Working />}
      {running && items.at(-1)?.kind === "assistant" && <Working subtle />}
    </div>
  );
}

function Working({ subtle }: { subtle?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className={cn("flex items-center gap-2 text-[12px] text-muted", subtle && "opacity-70")}>
      <LoaderCircle className="size-3.5 animate-spin text-accent" />
      {t("agent.working")}
    </div>
  );
}

function Item({ item, onSend, running }: { item: ChatItem; onSend: (text: string) => Promise<void>; running: boolean }) {
  switch (item.kind) {
    case "user":
      return <UserMessage text={item.text} images={item.images} />;
    case "assistant":
      return (
        <div className="space-y-2">
          {item.blocks.map((b, i) => (
            <BlockView key={i} block={b} running={running} />
          ))}
        </div>
      );
    case "result":
      return <ResultLine item={item} onSend={onSend} />;
    case "notice":
      return <Notice item={item} />;
  }
}

function UserMessage({ text, images }: { text: string; images: string[] }) {
  const { t } = useTranslation();
  const workspace = useApp((s) => s.workspace);
  const [expanded, setExpanded] = React.useState(false);
  const lines = text.split("\n");
  const long = lines.length > 8 || text.length > 700;
  const shown = long && !expanded ? lines.slice(0, 8).join("\n").slice(0, 700) : text;
  return (
    <div className="ml-6 rounded-xl rounded-tr-sm border border-border bg-surface-2 px-3 py-2">
      {images.length > 0 && workspace && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {images.map((src) => (
            <img
              key={src}
              src={mediaUrl(workspace.root, src, workspace.separator)}
              alt=""
              className="h-20 max-w-[120px] rounded-md border border-border object-cover"
            />
          ))}
        </div>
      )}
      {text && <p className="selectable text-[13px] leading-relaxed whitespace-pre-wrap">{shown}{long && !expanded ? "…" : ""}</p>}
      {long && (
        <button onClick={() => setExpanded((v) => !v)} className="mt-1 text-[11.5px] font-medium text-accent-text">
          {expanded ? t("common.showLess") : t("common.showMore")}
        </button>
      )}
    </div>
  );
}

function BlockView({ block, running }: { block: Block; running: boolean }) {
  if (block.kind === "text") return block.text.trim() ? <MarkdownView source={block.text} /> : null;
  if (block.kind === "thinking") return <Thinking text={block.text} />;
  return <ToolCall block={block} running={running} />;
}

function Thinking({ text }: { text: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = React.useState(false);
  if (!text.trim()) return null;
  return (
    <div className="text-[12px] text-muted">
      <button onClick={() => setOpen((v) => !v)} className="flex items-center gap-1.5 hover:text-foreground">
        <Brain className="size-3.5" />
        {t("agent.thinking")}
        <ChevronRight className={cn("size-3 transition-transform", open && "rotate-90")} />
      </button>
      {open && <p className="selectable mt-1 border-l-2 border-border pl-3 whitespace-pre-wrap italic">{text}</p>}
    </div>
  );
}

const TOOL_ICONS: Record<string, React.ReactNode> = {
  Read: <FileText />,
  Write: <Pencil />,
  Edit: <Pencil />,
  MultiEdit: <Pencil />,
  NotebookEdit: <Pencil />,
  Bash: <SquareTerminal />,
  Glob: <Search />,
  Grep: <Search />,
  LS: <Search />,
  WebSearch: <Globe />,
  WebFetch: <Globe />,
  TodoWrite: <ListChecks />,
  Task: <Users />,
  Agent: <Users />,
  Skill: <Sparkles />,
};

function relativize(path: string, root?: string): string {
  if (!root) return path;
  const norm = (s: string) => s.replace(/\\/g, "/").toLowerCase();
  const p = path.replace(/\\/g, "/");
  const r = root.replace(/\\/g, "/").replace(/\/$/, "");
  return norm(p).startsWith(norm(r) + "/") ? p.slice(r.length + 1) : p;
}

function toolSummary(block: Extract<Block, { kind: "tool" }>, root?: string): string {
  const i = block.input;
  const str = (k: string) => (typeof i[k] === "string" ? (i[k] as string) : "");
  switch (block.name) {
    case "Read":
    case "Write":
    case "Edit":
    case "MultiEdit":
    case "NotebookEdit":
      return relativize(str("file_path") || str("notebook_path"), root);
    case "Bash":
      return str("description") || str("command");
    case "Glob":
    case "Grep":
      return str("pattern");
    case "WebSearch":
      return str("query");
    case "WebFetch":
      return str("url");
    case "Skill":
      return str("skill") || str("command");
    case "Task":
    case "Agent":
      return str("description");
    case "TodoWrite":
      return "";
    default:
      return Object.values(i).find((v) => typeof v === "string")?.toString() ?? "";
  }
}

function ToolCall({ block, running }: { block: Extract<Block, { kind: "tool" }>; running: boolean }) {
  const { t } = useTranslation();
  const root = useApp((s) => s.workspace?.root);
  const [open, setOpen] = React.useState(false);
  const pending = !block.result && running;
  const failed = block.result?.isError;
  const label = block.name.startsWith("mcp__")
    ? block.name.replace(/^mcp__/, "").replace("__", " · ")
    : t(`agent.tools.${block.name}`, { defaultValue: block.name });
  const summary = toolSummary(block, root);

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-background">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] transition-colors hover:bg-surface-2"
      >
        <span className="flex size-4 shrink-0 items-center justify-center text-muted [&_svg]:size-3.5">
          {pending ? <LoaderCircle className="animate-spin text-accent" /> : (TOOL_ICONS[block.name] ?? <Wrench />)}
        </span>
        <span className="shrink-0 font-medium">{label}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-muted">{summary}</span>
        {failed && <CircleAlert className="size-3.5 shrink-0 text-danger" />}
        {block.result && !failed && <CircleCheck className="size-3.5 shrink-0 text-success/80" />}
        <ChevronRight className={cn("size-3 shrink-0 text-faint transition-transform", open && "rotate-90")} />
      </button>
      {open && (
        <div className="selectable space-y-2 border-t border-border bg-surface-2/50 px-2.5 py-2">
          <pre className="max-h-48 overflow-auto font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-muted">
            {JSON.stringify(block.input, null, 2)}
          </pre>
          {block.result && (
            <pre
              className={cn(
                "max-h-64 overflow-auto border-t border-border pt-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap",
                failed ? "text-danger" : "text-foreground/85",
              )}
            >
              {block.result.text || (block.result.images ? t("agent.imageResult", { count: block.result.images }) : t("agent.noOutput"))}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

function ResultLine({ item, onSend }: { item: Extract<ChatItem, { kind: "result" }>; onSend: (text: string) => Promise<void> }) {
  const { t } = useTranslation();
  const seconds = item.durationMs ? (item.durationMs / 1000).toFixed(1) : null;
  return (
    <div className="space-y-2">
      {!item.ok && (
        <div className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/8 px-3 py-2 text-[12.5px] text-danger">
          <CircleAlert className="mt-0.5 size-4 shrink-0" />
          <span className="selectable">{item.text || t(`agent.resultErrors.${item.subtype}`, { defaultValue: item.subtype })}</span>
        </div>
      )}
      {item.denials.length > 0 && <Denials denials={item.denials} onSend={onSend} />}
      <p className="flex items-center gap-1.5 text-[11px] text-faint">
        {item.ok ? <CircleCheck className="size-3 text-success" /> : <CircleAlert className="size-3 text-danger" />}
        {item.ok ? t("agent.done") : t("agent.failed")}
        {seconds && <span>· {seconds}s</span>}
        {item.costUsd ? <span>· {formatCost(item.costUsd)}</span> : null}
      </p>
    </div>
  );
}

/** What was denied: the Bash command, or the tool's main argument. */
function deniedLabel(d: Denial): string {
  const cmd = typeof d.input.command === "string" ? d.input.command : "";
  const path = typeof d.input.file_path === "string" ? d.input.file_path : "";
  const detail = (cmd || path).replace(/\s+/g, " ").trim();
  return detail ? `${d.toolName}: ${detail}` : d.toolName;
}

function Denials({ denials, onSend }: { denials: Denial[]; onSend: (text: string) => Promise<void> }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: allowedList } = useQuery({ queryKey: ["agent-allowed-rules"], queryFn: api.agentAllowedRules });
  const [granted, setGranted] = React.useState<string[]>([]);
  // A rule granted from this box stays listed as allowed after the allowlist refreshes.
  const allowed = React.useMemo(() => {
    const set = new Set(allowedList ?? []);
    for (const rule of granted) set.delete(rule);
    return set;
  }, [allowedList, granted]);

  // One row per distinct rule, or per distinct denied call when no rule can help.
  const rows = React.useMemo(() => {
    const seen = new Set<string>();
    const out: { key: string; rule: string | null; label: string; reason?: string }[] = [];
    for (const d of denials) {
      const rule = allowedList ? ruleForDenial(d, allowed) : null;
      const label = rule ?? deniedLabel(d);
      const key = `${rule ? "rule" : "call"}:${label}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ key, rule, label, reason: d.reason });
    }
    return out;
  }, [denials, allowed, allowedList]);

  const allow = async (rule: string) => {
    try {
      const settings = await api.agentAllowRule(rule);
      useApp.getState().setSettings(settings);
      setGranted((g) => [...g, rule]);
      void qc.invalidateQueries({ queryKey: ["agent-allowed-rules"] });
      await onSend(t("agent.permissionGranted", { rule }));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div className="rounded-lg border border-warning/35 bg-warning/8 px-3 py-2.5">
      <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-warning">
        <ShieldAlert className="size-4" /> {t("agent.denied")}
      </p>
      <div className="mt-2 space-y-2">
        {rows.map((row) => (
          <div key={row.key} className="space-y-0.5">
            <div className="flex items-center justify-between gap-2">
              <code className="min-w-0 truncate rounded bg-surface-3 px-1.5 py-0.5 font-mono text-[11.5px]" title={row.label}>
                {row.label}
              </code>
              {row.rule && (
                <Button
                  size="xs"
                  className="shrink-0"
                  variant={granted.includes(row.rule) ? "ghost" : "secondary"}
                  disabled={granted.includes(row.rule)}
                  onClick={() => row.rule && allow(row.rule)}
                >
                  {granted.includes(row.rule) ? t("agent.allowed") : t("agent.allowAndContinue")}
                </Button>
              )}
            </div>
            {row.reason && <p className="selectable text-[11.5px] leading-snug text-muted">{row.reason}</p>}
          </div>
        ))}
      </div>
      {rows.some((r) => !r.rule) && <p className="mt-2 text-[11.5px] leading-snug text-muted">{t("agent.deniedNoRule")}</p>}
    </div>
  );
}

function Notice({ item }: { item: Extract<ChatItem, { kind: "notice" }> }) {
  const { t } = useTranslation();
  const [open, setOpen] = React.useState(false);
  const tone =
    item.tone === "error" ? "text-danger border-danger/30 bg-danger/8" : item.tone === "warn" ? "text-warning border-warning/30 bg-warning/8" : "text-muted border-border bg-surface-2";
  return (
    <div className={cn("rounded-lg border px-3 py-2 text-[12px]", tone)}>
      <div className="flex items-center justify-between gap-2">
        <span>{t(`agent.notices.${item.code}`, { code: item.text, defaultValue: item.text ?? item.code })}</span>
        {item.detail && (
          <button onClick={() => setOpen((v) => !v)} className="shrink-0 font-medium underline-offset-2 hover:underline">
            {open ? t("common.hide") : t("common.details")}
          </button>
        )}
      </div>
      {open && item.detail && <pre className="selectable mt-2 max-h-48 overflow-auto font-mono text-[11px] whitespace-pre-wrap opacity-90">{item.detail}</pre>}
    </div>
  );
}
