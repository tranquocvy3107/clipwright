import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Film, FilePlus, FolderOpen, FolderPlus, ImagePlus, Play, Plus, Rocket, Sparkles } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { FileTree, useExpanded } from "@/components/FileTree";
import { Button } from "@/components/ui/button";
import { confirmDialog, promptDialog } from "@/components/ui/dialogs";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  Dialog,
  DialogContent,
  Tip,
} from "@/components/ui/overlay";
import { EmptyState, Field, Input, Spinner } from "@/components/ui/primitives";
import { Panel, PanelGroup, PanelHeader, ResizeHandle } from "@/components/ui/resizable";
import { ChatPanel } from "@/features/agent/ChatPanel";
import { projectKickoffPrompt } from "@/features/agent/prompts";
import { sendToSubject } from "@/features/agent/threads";
import { FileEditor } from "@/features/knowledge/FileEditor";
import { MediaReview } from "@/features/review/MediaReview";
import { useTree } from "@/hooks/queries";
import { api, errorMessage } from "@/lib/api";
import { AUDIO_EXTS, fileUrl, IMAGE_EXTS, isImage, isVideo, VIDEO_EXTS } from "@/lib/paths";
import type { TreeNode } from "@/lib/types";
import { formatBytes, slugify } from "@/lib/utils";
import { useApp } from "@/stores/app";
import { useStudioUi } from "./actions";

const BRIEF_FALLBACK = `# Brief: {{title}}

## Sản phẩm
- Tên sản phẩm:
- Link affiliate:
- Thông tin chính:

## Nội dung
- Chủ đề, ngách:
- Góc nội dung:
- Gợi ý hook:

## Phong cách
- Kiểu edit, trình bày:
- Giọng đọc:
- Thời lượng: 30–45 giây
`;

/** "projects/<name>" for any path inside a project. */
export function projectOf(path: string | null): string | null {
  if (!path) return null;
  const parts = path.split("/");
  return parts[0] === "projects" && parts[1] ? `projects/${parts[1]}` : null;
}

export function StudioView() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const selected = useApp((s) => s.studioPath);
  const { data: tree, isLoading } = useTree("projects", "media");
  const { expanded, toggle } = useExpanded(selected);
  const project = projectOf(selected);
  const selectedNode = React.useMemo(() => findNode(tree ?? [], selected), [tree, selected]);

  const select = (path: string | null) => useApp.getState().openStudio(path);

  const newFolder = async (parent: string) => {
    const name = await promptDialog({ title: t("studio.newFolder") });
    if (!name) return;
    try {
      await api.createDir(`${parent}/${slugify(name) || name}`);
      await qc.invalidateQueries({ queryKey: ["tree"] });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const importMedia = async (dest: string) => {
    const files = await api.pickFiles({
      title: t("studio.importMedia"),
      filters: [{ name: "Media", extensions: [...VIDEO_EXTS, ...IMAGE_EXTS, ...AUDIO_EXTS] }],
      multiple: true,
    });
    if (files.length === 0) return;
    try {
      const added = await api.importFiles(files, dest);
      await qc.invalidateQueries({ queryKey: ["tree"] });
      if (added[0]) select(added[0]);
      toast.success(t("studio.imported", { count: added.length }));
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
            <ContextMenuItem onSelect={() => importMedia(node.path)}>
              <ImagePlus /> {t("studio.importMedia")}
            </ContextMenuItem>
            <ContextMenuItem onSelect={() => newFolder(node.path)}>
              <FolderPlus /> {t("studio.newFolder")}
            </ContextMenuItem>
            <ContextMenuSeparator />
          </>
        )}
        {!node.isDir && (isVideo(node.path) || isImage(node.path)) && (
          <ContextMenuItem onSelect={() => api.openExternal(node.path)}>
            <Play /> {t("studio.openExternal")}
          </ContextMenuItem>
        )}
        <ContextMenuItem
          onSelect={async () => {
            const name = await promptDialog({ title: t("common.rename"), defaultValue: node.name });
            if (!name || name === node.name) return;
            const parent = node.path.split("/").slice(0, -1).join("/");
            const to = `${parent}/${name}`;
            try {
              await api.rename(node.path, to);
              await qc.invalidateQueries({ queryKey: ["tree"] });
              if (selected === node.path) select(to);
            } catch (e) {
              toast.error(errorMessage(e));
            }
          }}
        >
          {t("common.rename")}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => api.reveal(node.path)}>
          <FolderOpen /> {t("common.reveal")}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          danger
          onSelect={async () => {
            if (!(await confirmDialog({ title: t("common.deleteConfirm", { name: node.name }), description: t("common.trashHint"), danger: true, confirmLabel: t("common.delete") })))
              return;
            await api.remove(node.path);
            await qc.invalidateQueries({ queryKey: ["tree"] });
            if (selected?.startsWith(node.path)) select(null);
          }}
        >
          {t("common.delete")}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );

  return (
    <PanelGroup orientation="horizontal" className="h-full">
      <Panel defaultSize="250px" minSize="200px" maxSize="420px">
        <div className="flex h-full flex-col bg-surface">
          <PanelHeader
            title={t("studio.projects")}
            actions={
              <>
                <Tip label={t("studio.importMedia")}>
                  <Button size="icon-sm" variant="subtle" disabled={!project} onClick={() => project && importMedia(selectedNode?.isDir ? selectedNode.path : project)}>
                    <ImagePlus />
                  </Button>
                </Tip>
                <Tip label={t("studio.newProject")}>
                  <Button size="icon-sm" variant="subtle" onClick={() => useStudioUi.getState().setNewProjectOpen(true)}>
                    <Plus />
                  </Button>
                </Tip>
              </>
            }
          />
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {isLoading && <Spinner className="mx-auto mt-6 block" />}
            {!isLoading && (tree?.length ?? 0) === 0 && (
              <div className="px-2 py-6 text-center">
                <p className="text-[12.5px] text-muted">{t("studio.noProjects")}</p>
                <Button size="sm" variant="primary" className="mt-3" onClick={() => useStudioUi.getState().setNewProjectOpen(true)}>
                  <Plus /> {t("studio.newProject")}
                </Button>
              </div>
            )}
            <FileTree
              nodes={(tree ?? []).filter((n) => n.name !== "README.md")}
              selected={selected}
              onSelect={(n) => select(n.path)}
              expanded={expanded}
              onToggle={(p) => {
                toggle(p);
                if (!selected || !selected.startsWith(p)) select(p);
              }}
              renderMenu={renderMenu}
            />
          </div>
        </div>
      </Panel>
      <ResizeHandle />
      <Panel minSize="380px">
        <div className="h-full bg-background">
          <CenterPane node={selectedNode} path={selected} project={project} onImport={importMedia} />
        </div>
      </Panel>
      <ResizeHandle />
      <Panel defaultSize="360px" minSize="300px" maxSize="600px">
        {project ? (
          <ChatPanel
            subject={project}
            title={project.split("/")[1]}
            suggestions={[
              { label: t("studio.suggest.kickoff"), prompt: projectKickoffPrompt(project) },
              { label: t("studio.suggest.script"), prompt: t("studio.suggest.scriptPrompt", { dir: project }) },
              { label: t("studio.suggest.qa"), prompt: t("studio.suggest.qaPrompt", { dir: project }) },
            ]}
          />
        ) : (
          <div className="h-full bg-surface">
            <EmptyState icon={<Sparkles />} title={t("studio.chatEmptyTitle")} description={t("studio.chatEmptyBody")} />
          </div>
        )}
      </Panel>
      <NewProjectDialog onCreated={(brief) => select(brief)} />
    </PanelGroup>
  );
}

function findNode(nodes: TreeNode[], path: string | null): TreeNode | null {
  if (!path) return null;
  for (const n of nodes) {
    if (n.path === path) return n;
    if (n.children && path.startsWith(`${n.path}/`)) {
      const found = findNode(n.children, path);
      if (found) return found;
    }
  }
  return null;
}

function CenterPane({
  node,
  path,
  project,
  onImport,
}: {
  node: TreeNode | null;
  path: string | null;
  project: string | null;
  onImport: (dest: string) => void;
}) {
  const { t } = useTranslation();
  if (!path || !node) {
    return (
      <EmptyState
        icon={<Film />}
        title={t("studio.emptyTitle")}
        description={t("studio.emptyBody")}
        action={
          <Button variant="primary" onClick={() => useStudioUi.getState().setNewProjectOpen(true)}>
            <Plus /> {t("studio.newProject")}
          </Button>
        }
      />
    );
  }
  if (node.isDir) return <FolderOverview node={node} onImport={onImport} />;
  if (isVideo(path) || isImage(path)) {
    return <MediaReview key={path} path={path} subject={project ?? ""} subjectTitle={project?.split("/")[1]} />;
  }
  const isBrief = path.endsWith("/brief.md");
  return (
    <FileEditor
      key={path}
      path={path}
      extraActions={
        isBrief && project ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={async () => {
              try {
                await sendToSubject(project, projectKickoffPrompt(project), [], project.split("/")[1]);
                toast.success(t("studio.kickoffSent"));
              } catch (e) {
                toast.error(errorMessage(e));
              }
            }}
          >
            <Rocket /> {t("studio.sendBrief")}
          </Button>
        ) : undefined
      }
    />
  );
}

function FolderOverview({ node, onImport }: { node: TreeNode; onImport: (dest: string) => void }) {
  const { t } = useTranslation();
  const files = (node.children ?? []).filter((c) => !c.isDir);
  const media = files.filter((c) => isVideo(c.path) || isImage(c.path));
  const docs = files.filter((c) => !isVideo(c.path) && !isImage(c.path));
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[960px] px-8 py-7">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-[12px] text-faint">{node.path}</p>
            <h2 className="mt-0.5 text-[20px] font-semibold tracking-tight">{node.name}</h2>
          </div>
          <div className="flex gap-2">
            <Button onClick={() => api.reveal(node.path)}>
              <FolderOpen /> {t("common.reveal")}
            </Button>
            <Button variant="primary" onClick={() => onImport(node.path)}>
              <ImagePlus /> {t("studio.importMedia")}
            </Button>
          </div>
        </div>
        {docs.length > 0 && (
          <div className="mt-6 flex flex-wrap gap-2">
            {docs.map((d) => (
              <button
                key={d.path}
                onClick={() => useApp.getState().openStudio(d.path)}
                className="flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-[12.5px] shadow-sm transition-colors hover:border-border-strong"
              >
                <FilePlus className="size-3.5 text-muted" /> {d.name}
              </button>
            ))}
          </div>
        )}
        {media.length === 0 ? (
          <EmptyState className="mt-6 h-auto rounded-xl border border-dashed border-border py-12" icon={<Film />} title={t("studio.noMedia")} description={t("studio.noMediaBody")} />
        ) : (
          <div className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
            {media.map((m) => (
              <MediaCard key={m.path} node={m} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function MediaCard({ node }: { node: TreeNode }) {
  const root = useApp((s) => s.workspace?.root);
  const { data: thumb } = useQuery({
    queryKey: ["thumb", root, node.path, node.modified],
    queryFn: () => api.mediaThumb(node.path),
    staleTime: Infinity,
  });
  return (
    <button
      onClick={() => useApp.getState().openStudio(node.path)}
      className="group overflow-hidden rounded-xl border border-border bg-surface text-left shadow-sm transition-all hover:-translate-y-px hover:border-border-strong hover:shadow-md"
    >
      <div className="relative aspect-[9/14] bg-[#0c0c0f]">
        {thumb ? <img src={fileUrl(thumb)} alt="" loading="lazy" className="size-full object-contain" /> : <Spinner className="absolute top-1/2 left-1/2 -translate-1/2 text-white/40" />}
        {isVideo(node.path) && <Play className="absolute right-2 bottom-2 size-4 text-white/80" />}
      </div>
      <div className="p-2.5">
        <p className="truncate text-[12.5px] font-medium">{node.name}</p>
        <p className="text-[11px] text-faint">{formatBytes(node.size)}</p>
      </div>
    </button>
  );
}

function NewProjectDialog({ onCreated }: { onCreated: (briefPath: string) => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const open = useStudioUi((s) => s.newProjectOpen);
  const setOpen = useStudioUi((s) => s.setNewProjectOpen);
  const [name, setName] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const slug = slugify(name);

  const create = async () => {
    if (!slug) return;
    setBusy(true);
    const dir = `projects/${slug}`;
    try {
      if (await api.exists(dir)) throw new Error(t("studio.projectExists"));
      let template = BRIEF_FALLBACK;
      if (await api.exists("knowledge/templates/brief.md")) template = await api.readText("knowledge/templates/brief.md");
      await api.createDir(dir);
      await api.createFile(`${dir}/brief.md`, template.replace(/\{\{title\}\}/g, name.trim()));
      await api.createDir(`${dir}/assets`);
      await api.createDir(`${dir}/renders`);
      await qc.invalidateQueries({ queryKey: ["tree"] });
      await qc.invalidateQueries({ queryKey: ["workspace-info"] });
      setOpen(false);
      setName("");
      onCreated(`${dir}/brief.md`);
      toast.success(t("studio.projectCreated"), { description: t("studio.projectCreatedHint") });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        title={t("studio.newProject")}
        description={t("studio.newProjectHint")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button variant="primary" disabled={!slug || busy} onClick={create}>
              {t("studio.createProject")}
            </Button>
          </>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <Field label={t("studio.projectName")} hint={slug ? `projects/${slug}/` : undefined}>
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={t("studio.projectPlaceholder")} />
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}
