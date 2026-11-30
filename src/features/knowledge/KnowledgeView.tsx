import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, FilePlus, FolderPlus, GraduationCap, Library, Plus, ScrollText, Sparkles, Store } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { FileTree, useExpanded, type ChangeMap } from "@/components/FileTree";
import { Button } from "@/components/ui/button";
import { confirmDialog, promptDialog } from "@/components/ui/dialogs";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger, Menu, MenuContent, MenuItem, MenuTrigger, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlay";
import { EmptyState } from "@/components/ui/primitives";
import { PanelGroup, Panel, ResizeHandle } from "@/components/ui/resizable";
import { ChatPanel } from "@/features/agent/ChatPanel";
import { useLibrary, useTree, useVcsStatus } from "@/hooks/queries";
import { api, errorMessage } from "@/lib/api";
import type { TreeNode } from "@/lib/types";
import { cn, slugify } from "@/lib/utils";
import { useApp } from "@/stores/app";
import { ChangesPanel } from "./ChangesPanel";
import { DiffPane, type DiffTarget } from "./DiffPane";
import { FileEditor } from "./FileEditor";
import { FileHistory } from "./FileHistory";
import { SkillCatalog } from "./SkillCatalog";
import { VersionsPanel } from "./VersionsPanel";

const RULE_FILES = ["AGENTS.md", "CLAUDE.md"];

const SKILL_TEMPLATE = (name: string) => `---
name: ${name}
description: Mô tả ngắn khi nào dùng skill này. Agent dựa vào mô tả này để quyết định có nạp skill hay không.
---

# ${name}

## Khi nào dùng

## Các bước

1.

## Lưu ý
`;

type Center = { kind: "file"; path: string } | { kind: "history"; path: string } | { kind: "diff"; target: DiffTarget } | null;

export function KnowledgeView() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const knowledgePath = useApp((s) => s.knowledgePath);
  const panel = useApp((s) => s.knowledgePanel);
  const [center, setCenter] = React.useState<Center>(knowledgePath ? { kind: "file", path: knowledgePath } : null);
  const [catalogOpen, setCatalogOpen] = React.useState(false);
  const [rightTab, setRightTab] = React.useState<string>(panel);

  React.useEffect(() => setRightTab(panel), [panel]);
  React.useEffect(() => {
    if (knowledgePath) setCenter({ kind: "file", path: knowledgePath });
  }, [knowledgePath]);

  const { data: changes } = useVcsStatus();
  const changeMap: ChangeMap = React.useMemo(() => new Map((changes ?? []).map((c) => [c.path, c.status])), [changes]);
  const { data: rootFiles } = useTree("", "text");
  const { data: skills } = useTree(".claude/skills", "text");
  const { data: docs } = useTree("knowledge", "text");
  const { data: library } = useLibrary();

  const selectedPath = center?.kind === "file" || center?.kind === "history" ? center.path : center?.kind === "diff" ? center.target.path : null;
  const { expanded, toggle } = useExpanded(selectedPath, ["knowledge"]);

  const openFile = (path: string) => {
    useApp.setState({ knowledgePath: path });
    setCenter({ kind: "file", path });
  };

  const rules = (rootFiles ?? []).filter((n) => !n.isDir && RULE_FILES.includes(n.name));
  const learnings = (library ?? []).filter((e) => e.hasLearnings || e.hasAnalysis);

  const createSkill = async () => {
    const name = await promptDialog({
      title: t("knowledge.newSkill"),
      description: t("knowledge.newSkillHint"),
      placeholder: "hook-cau-hoi",
      validate: (v) => (slugify(v) ? null : t("common.required")),
    });
    if (!name) return;
    const slug = slugify(name);
    const path = `.claude/skills/${slug}/SKILL.md`;
    try {
      await api.createFile(path, SKILL_TEMPLATE(slug));
      await qc.invalidateQueries({ queryKey: ["tree"] });
      openFile(path);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const createDoc = async (dir = "knowledge") => {
    const name = await promptDialog({ title: t("knowledge.newDoc"), placeholder: "cach-viet-cta.md" });
    if (!name) return;
    const file = name.endsWith(".md") ? name : `${slugify(name)}.md`;
    const path = `${dir}/${file}`;
    try {
      await api.createFile(path, `# ${name.replace(/\.md$/, "")}\n\n`);
      await qc.invalidateQueries({ queryKey: ["tree"] });
      openFile(path);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const createFolder = async (dir = "knowledge") => {
    const name = await promptDialog({ title: t("knowledge.newFolder") });
    if (!name) return;
    try {
      await api.createDir(`${dir}/${slugify(name)}`);
      await qc.invalidateQueries({ queryKey: ["tree"] });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const renderMenu = (node: TreeNode, trigger: React.ReactElement) => (
    <ContextMenu>
      <ContextMenuTrigger asChild>{trigger}</ContextMenuTrigger>
      <ContextMenuContent>
        {node.isDir && (
          <>
            <ContextMenuItem onSelect={() => createDoc(node.path)}>
              <FilePlus /> {t("knowledge.newDoc")}
            </ContextMenuItem>
            <ContextMenuItem onSelect={() => createFolder(node.path)}>
              <FolderPlus /> {t("knowledge.newFolder")}
            </ContextMenuItem>
            <ContextMenuSeparator />
          </>
        )}
        {!node.isDir && (
          <ContextMenuItem onSelect={() => setCenter({ kind: "history", path: node.path })}>
            <ScrollText /> {t("knowledge.fileHistory")}
          </ContextMenuItem>
        )}
        <ContextMenuItem
          onSelect={async () => {
            const name = await promptDialog({ title: t("common.rename"), defaultValue: node.name });
            if (!name || name === node.name) return;
            const parent = node.path.split("/").slice(0, -1).join("/");
            try {
              await api.rename(node.path, parent ? `${parent}/${name}` : name);
              await qc.invalidateQueries({ queryKey: ["tree"] });
            } catch (e) {
              toast.error(errorMessage(e));
            }
          }}
        >
          {t("common.rename")}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => api.reveal(node.path)}>{t("common.reveal")}</ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          danger
          onSelect={async () => {
            if (!(await confirmDialog({ title: t("common.deleteConfirm", { name: node.name }), description: t("common.trashHint"), danger: true, confirmLabel: t("common.delete") })))
              return;
            await api.remove(node.path);
            await qc.invalidateQueries({ queryKey: ["tree"] });
            if (selectedPath?.startsWith(node.path)) setCenter(null);
          }}
        >
          {t("common.delete")}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );

  return (
    <PanelGroup orientation="horizontal" className="h-full">
      <Panel defaultSize="260px" minSize="200px" maxSize="420px">
        <div className="flex h-full flex-col bg-surface">
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-border px-3">
            <span className="text-[13px] font-semibold">{t("nav.knowledge")}</span>
            <div className="flex items-center gap-0.5">
              <Button size="icon-sm" variant="subtle" title={t("knowledge.catalog")} onClick={() => setCatalogOpen(true)}>
                <Store />
              </Button>
              <Menu>
                <MenuTrigger asChild>
                  <Button size="icon-sm" variant="subtle">
                    <Plus />
                  </Button>
                </MenuTrigger>
                <MenuContent align="end">
                  <MenuItem onSelect={createSkill}>
                    <Sparkles /> {t("knowledge.newSkill")}
                  </MenuItem>
                  <MenuItem onSelect={() => createDoc()}>
                    <FilePlus /> {t("knowledge.newDoc")}
                  </MenuItem>
                  <MenuItem onSelect={() => createFolder()}>
                    <FolderPlus /> {t("knowledge.newFolder")}
                  </MenuItem>
                </MenuContent>
              </Menu>
            </div>
          </div>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-2">
            <TreeSection icon={<ScrollText />} title={t("knowledge.sections.rules")}>
              <FileTree nodes={rules} selected={selectedPath} onSelect={(n) => openFile(n.path)} changes={changeMap} expanded={expanded} onToggle={toggle} renderMenu={renderMenu} />
            </TreeSection>
            <TreeSection icon={<Sparkles />} title={t("knowledge.sections.skills")} count={skills?.length}>
              <FileTree nodes={skills ?? []} selected={selectedPath} onSelect={(n) => openFile(n.path)} changes={changeMap} expanded={expanded} onToggle={toggle} renderMenu={renderMenu} />
            </TreeSection>
            <TreeSection icon={<BookOpen />} title={t("knowledge.sections.docs")}>
              <FileTree nodes={docs ?? []} selected={selectedPath} onSelect={(n) => openFile(n.path)} changes={changeMap} expanded={expanded} onToggle={toggle} renderMenu={renderMenu} />
            </TreeSection>
            <TreeSection icon={<GraduationCap />} title={t("knowledge.sections.learnings")} count={learnings.length}>
              {learnings.length === 0 && <p className="px-2 py-1 text-[12px] text-faint">{t("knowledge.noLearnings")}</p>}
              {learnings.map((e) => {
                const path = `${e.dir}/${e.hasLearnings ? "learnings.md" : "analysis.md"}`;
                return (
                  <button
                    key={e.id}
                    onClick={() => openFile(path)}
                    className={cn(
                      "flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] transition-colors hover:bg-surface-2",
                      selectedPath === path && "bg-accent-soft",
                    )}
                    title={path}
                  >
                    <Library className="size-4 shrink-0 text-muted" />
                    <span className="truncate">{e.title}</span>
                  </button>
                );
              })}
            </TreeSection>
          </div>
        </div>
      </Panel>
      <ResizeHandle />
      <Panel minSize="360px">
        <div className="h-full bg-background">
          {center?.kind === "file" && (
            <FileEditor
              key={center.path}
              path={center.path}
              changeStatus={changeMap.get(center.path)}
              impact={RULE_FILES.includes(center.path) || center.path.startsWith(".claude/") || center.path.startsWith("knowledge/")}
              onShowHistory={() => setCenter({ kind: "history", path: center.path })}
              onShowDiff={() => setCenter({ kind: "diff", target: { path: center.path } })}
            />
          )}
          {center?.kind === "history" && (
            <FileHistory path={center.path} onBack={() => setCenter({ kind: "file", path: center.path })} onShowDiff={(rev) => setCenter({ kind: "diff", target: { path: center.path, rev } })} />
          )}
          {center?.kind === "diff" && <DiffPane target={center.target} onOpenFile={openFile} />}
          {!center && (
            <EmptyState icon={<BookOpen />} title={t("knowledge.emptyTitle")} description={t("knowledge.emptyBody")} />
          )}
        </div>
      </Panel>
      <ResizeHandle />
      <Panel defaultSize="360px" minSize="300px" maxSize="560px">
        <Tabs value={rightTab} onValueChange={setRightTab} className="flex h-full flex-col bg-surface">
          <TabsList>
            <TabsTrigger value="changes">
              {t("knowledge.tabs.changes")}
              {(changes?.length ?? 0) > 0 && <span className="rounded-full bg-accent px-1.5 text-[10px] leading-4 font-semibold text-accent-foreground">{changes?.length}</span>}
            </TabsTrigger>
            <TabsTrigger value="versions">{t("knowledge.tabs.versions")}</TabsTrigger>
            <TabsTrigger value="agent">{t("knowledge.tabs.agent")}</TabsTrigger>
          </TabsList>
          <TabsContent value="changes" className="min-h-0 flex-1 data-[state=inactive]:hidden">
            <ChangesPanel
              changes={changes ?? []}
              activePath={center?.kind === "diff" && !center.target.rev ? center.target.path : null}
              onShowDiff={(path) => setCenter({ kind: "diff", target: { path } })}
            />
          </TabsContent>
          <TabsContent value="versions" className="min-h-0 flex-1 data-[state=inactive]:hidden">
            <VersionsPanel onShowDiff={(path, rev) => setCenter({ kind: "diff", target: { path, rev } })} />
          </TabsContent>
          <TabsContent value="agent" className="min-h-0 flex-1 data-[state=inactive]:hidden">
            <ChatPanel
              subject=""
              title={t("knowledge.agentThreadTitle")}
              suggestions={[
                { label: t("knowledge.suggest.audit"), prompt: t("knowledge.suggest.auditPrompt") },
                { label: t("knowledge.suggest.consolidate"), prompt: t("knowledge.suggest.consolidatePrompt") },
                { label: t("knowledge.suggest.newSkill"), prompt: t("knowledge.suggest.newSkillPrompt") },
              ]}
            />
          </TabsContent>
        </Tabs>
      </Panel>
      <SkillCatalog open={catalogOpen} onOpenChange={setCatalogOpen} onInstalling={() => setRightTab("agent")} />
    </PanelGroup>
  );
}

function TreeSection({ icon, title, count, children }: { icon: React.ReactNode; title: string; count?: number; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="flex h-7 items-center gap-1.5 px-2 text-[11px] font-semibold tracking-wide text-faint uppercase [&_svg]:size-3.5">
        {icon}
        {title}
        {count != null && count > 0 && <span className="font-normal normal-case">· {count}</span>}
      </h3>
      {children}
    </section>
  );
}

export function useHeadQuery() {
  const root = useApp((s) => s.workspace?.root);
  return useQuery({ queryKey: ["vcs", "head", root], queryFn: api.vcsHead, enabled: Boolean(root) });
}
