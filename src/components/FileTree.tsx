import { ChevronRight, File, FileCode, FileText, Film, Folder, FolderOpen, Image, Music, Sparkles } from "lucide-react";
import * as React from "react";
import type { TreeNode } from "@/lib/types";
import { cn } from "@/lib/utils";

export type ChangeMap = Map<string, string>;

function iconFor(node: TreeNode, open: boolean) {
  if (node.isDir) return open ? <FolderOpen className="text-accent-text/80" /> : <Folder className="text-accent-text/80" />;
  if (node.name === "SKILL.md") return <Sparkles className="text-warning" />;
  switch (node.ext) {
    case "md":
    case "markdown":
    case "txt":
      return <FileText />;
    case "json":
    case "yaml":
    case "yml":
    case "toml":
    case "js":
    case "ts":
    case "tsx":
    case "jsx":
    case "css":
    case "html":
      return <FileCode />;
    case "mp4":
    case "mov":
    case "m4v":
    case "webm":
    case "mkv":
    case "avi":
      return <Film className="text-info" />;
    case "png":
    case "jpg":
    case "jpeg":
    case "webp":
    case "gif":
      return <Image className="text-success" />;
    case "mp3":
    case "wav":
    case "m4a":
    case "flac":
    case "ogg":
      return <Music />;
    default:
      return <File />;
  }
}

const STATUS_STYLE: Record<string, string> = {
  added: "text-success",
  modified: "text-warning",
  deleted: "text-danger",
  conflicted: "text-danger",
};
const STATUS_LETTER: Record<string, string> = { added: "A", modified: "M", deleted: "D", conflicted: "!" };

function hasChangeUnder(path: string, changes?: ChangeMap) {
  if (!changes) return false;
  const prefix = `${path}/`;
  for (const p of changes.keys()) if (p.startsWith(prefix)) return true;
  return false;
}

export function FileTree({
  nodes,
  selected,
  onSelect,
  changes,
  depth = 0,
  expanded,
  onToggle,
  renderMenu,
}: {
  nodes: TreeNode[];
  selected: string | null;
  onSelect: (node: TreeNode) => void;
  changes?: ChangeMap;
  depth?: number;
  expanded: Set<string>;
  onToggle: (path: string) => void;
  renderMenu?: (node: TreeNode, trigger: React.ReactElement) => React.ReactNode;
}) {
  return (
    <ul role={depth === 0 ? "tree" : "group"}>
      {nodes.map((node) => {
        const open = expanded.has(node.path);
        const change = changes?.get(node.path);
        const dirChanged = node.isDir && hasChangeUnder(node.path, changes);
        const row = (
          <button
            onClick={() => (node.isDir ? onToggle(node.path) : onSelect(node))}
            onDoubleClick={() => node.isDir && onSelect(node)}
            className={cn(
              "group flex h-7 w-full items-center gap-1.5 rounded-md pr-2 text-left text-[13px] transition-colors hover:bg-surface-2 [&_svg]:size-4 [&_svg]:shrink-0",
              selected === node.path && "bg-accent-soft text-foreground hover:bg-accent-soft",
            )}
            style={{ paddingLeft: 6 + depth * 14 }}
            title={node.path}
          >
            <ChevronRight
              className={cn("!size-3 text-faint transition-transform", node.isDir ? "" : "invisible", open && "rotate-90")}
            />
            <span className="text-muted">{iconFor(node, open)}</span>
            <span className={cn("min-w-0 flex-1 truncate", change && STATUS_STYLE[change])}>{node.name}</span>
            {change && <span className={cn("font-mono text-[10.5px] font-semibold", STATUS_STYLE[change])}>{STATUS_LETTER[change]}</span>}
            {dirChanged && !change && <span className="size-1.5 rounded-full bg-warning" />}
          </button>
        );
        return (
          <li key={node.path} role="treeitem" aria-expanded={node.isDir ? open : undefined}>
            {renderMenu ? renderMenu(node, row) : row}
            {node.isDir && open && node.children && node.children.length > 0 && (
              <FileTree
                nodes={node.children}
                selected={selected}
                onSelect={onSelect}
                changes={changes}
                depth={depth + 1}
                expanded={expanded}
                onToggle={onToggle}
                renderMenu={renderMenu}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Expanded-folder state that also opens the ancestors of the selected path. */
export function useExpanded(selected: string | null, initial: string[] = []) {
  const [expanded, setExpanded] = React.useState<Set<string>>(() => new Set(initial));
  React.useEffect(() => {
    if (!selected) return;
    const parts = selected.split("/");
    setExpanded((prev) => {
      const next = new Set(prev);
      for (let i = 1; i < parts.length; i++) next.add(parts.slice(0, i).join("/"));
      return next;
    });
  }, [selected]);
  const toggle = React.useCallback((path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);
  return { expanded, toggle, setExpanded };
}
