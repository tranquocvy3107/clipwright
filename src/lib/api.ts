import { invoke } from "@tauri-apps/api/core";
import type {
  AgentStatus,
  AppInfo,
  CommitDetail,
  CommitInfo,
  FileChange,
  FileDiff,
  FolderInspect,
  HeadInfo,
  ImageInput,
  JobInfo,
  LibraryEntry,
  LibraryPatch,
  Manifest,
  MediaInfo,
  ReviewDoc,
  Settings,
  TagInfo,
  ThreadMeta,
  ToolInfo,
  Transcript,
  TreeNode,
  WorkspaceInfo,
} from "./types";

export class ApiError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "ApiError";
  }
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    if (e && typeof e === "object" && "code" in e && "message" in e) {
      const err = e as { code: string; message: string };
      throw new ApiError(err.code, err.message);
    }
    throw new ApiError("unknown", typeof e === "string" ? e : String(e));
  }
}

export interface DialogFilter {
  name: string;
  extensions: string[];
}

export const api = {
  appInfo: () => call<AppInfo>("app_info"),
  settingsGet: () => call<Settings>("settings_get"),
  settingsSet: (settings: Settings) => call<Settings>("settings_set", { settings }),
  toolsList: () => call<ToolInfo[]>("tools_list"),
  toolsRefresh: () => call<ToolInfo[]>("tools_refresh"),
  jobsList: () => call<JobInfo[]>("jobs_list"),

  pickFiles: (opts: { title?: string; filters?: DialogFilter[]; multiple?: boolean }) =>
    call<string[]>("dialog_pick_files", {
      title: opts.title ?? null,
      filters: opts.filters ?? [],
      multiple: opts.multiple ?? false,
    }),
  pickFolder: (title?: string) => call<string | null>("dialog_pick_folder", { title: title ?? null }),

  workspaceInspect: (path: string) => call<FolderInspect>("workspace_inspect", { path }),
  workspaceCreate: (path: string) => call<WorkspaceInfo>("workspace_create", { path }),
  workspaceOpen: (path: string) => call<WorkspaceInfo>("workspace_open", { path }),
  workspaceCurrent: () => call<WorkspaceInfo | null>("workspace_current"),
  workspaceInfo: () => call<WorkspaceInfo>("workspace_info"),
  workspaceClose: () => call<void>("workspace_close"),
  workspaceRepair: () => call<string[]>("workspace_repair"),

  tree: (path: string, filter: "all" | "media" | "text" = "all") => call<TreeNode[]>("fs_tree", { path, filter }),
  readText: (path: string) => call<string>("fs_read_text", { path }),
  writeText: (path: string, content: string) => call<void>("fs_write_text", { path, content }),
  exists: (path: string) => call<boolean>("fs_exists", { path }),
  createDir: (path: string) => call<void>("fs_create_dir", { path }),
  createFile: (path: string, content?: string) => call<void>("fs_create_file", { path, content: content ?? null }),
  rename: (from: string, to: string) => call<void>("fs_rename", { from, to }),
  remove: (path: string) => call<void>("fs_delete", { path }),
  importFiles: (sources: string[], dest: string) => call<string[]>("fs_import", { sources, dest }),
  reveal: (path: string) => call<void>("fs_reveal", { path }),
  openExternal: (path: string) => call<void>("fs_open_external", { path }),
  openUrl: (url: string) => call<void>("os_open_url", { url }),

  vcsStatus: () => call<FileChange[]>("vcs_status"),
  vcsHead: () => call<HeadInfo | null>("vcs_head"),
  vcsCommit: (message: string, paths?: string[]) => call<CommitInfo>("vcs_commit", { message, paths: paths ?? null }),
  vcsLog: (path?: string, limit = 100, skip = 0) => call<CommitInfo[]>("vcs_log", { path: path ?? null, limit, skip }),
  vcsCommitDetail: (id: string) => call<CommitDetail>("vcs_commit_detail", { id }),
  vcsFileDiff: (path: string, rev?: string) => call<FileDiff>("vcs_file_diff", { path, rev: rev ?? null }),
  vcsFileAt: (path: string, rev: string) => call<string | null>("vcs_file_at", { path, rev }),
  vcsRestoreFile: (path: string, rev: string) => call<void>("vcs_restore_file", { path, rev }),
  vcsDiscard: (paths: string[]) => call<void>("vcs_discard", { paths }),
  vcsTags: () => call<TagInfo[]>("vcs_tags"),
  vcsCreateTag: (name: string, message: string) => call<TagInfo>("vcs_create_tag", { name, message }),

  mediaProbe: (path: string) => call<MediaInfo>("media_probe", { path }),
  mediaFrame: (path: string, time: number, maxDim?: number) =>
    call<string>("media_frame", { path, time, maxDim: maxDim ?? null }),
  mediaThumb: (path: string) => call<string | null>("media_thumb", { path }),

  libraryList: () => call<LibraryEntry[]>("library_list"),
  libraryGet: (id: string) => call<LibraryEntry>("library_get", { id }),
  libraryImportFiles: (paths: string[]) => call<LibraryEntry[]>("library_import_files", { paths }),
  libraryImportUrl: (url: string) => call<LibraryEntry>("library_import_url", { url }),
  libraryUpdate: (id: string, patch: LibraryPatch) => call<LibraryEntry>("library_update", { id, patch }),
  libraryDelete: (id: string) => call<void>("library_delete", { id }),
  libraryPrepare: (id: string) => call<JobInfo>("library_prepare", { id }),
  libraryManifest: (id: string) => call<Manifest | null>("library_manifest", { id }),
  libraryTranscript: (id: string) => call<Transcript | null>("library_transcript", { id }),

  reviewLoad: (media: string) => call<ReviewDoc>("review_load", { media }),
  reviewSave: (media: string, annotations: unknown[]) => call<void>("review_save", { media, annotations }),
  reviewSnapshot: (media: string, label: string, data: string) =>
    call<string>("review_snapshot", { media, label, data }),

  agentThreads: (subject?: string) => call<ThreadMeta[]>("agent_threads", { subject: subject ?? null }),
  agentThreadCreate: (subject: string, title?: string) =>
    call<ThreadMeta>("agent_thread_create", { subject, title: title ?? null }),
  agentThreadRename: (threadId: string, title: string) => call<ThreadMeta>("agent_thread_rename", { threadId, title }),
  agentThreadDelete: (threadId: string) => call<void>("agent_thread_delete", { threadId }),
  agentThreadEvents: (threadId: string) => call<unknown[]>("agent_thread_events", { threadId }),
  agentSend: (threadId: string, text: string, images: ImageInput[] = []) =>
    call<void>("agent_send", { threadId, text, images }),
  agentStop: (threadId: string) => call<void>("agent_stop", { threadId }),
  agentStatus: () => call<AgentStatus[]>("agent_status"),
  agentAllowRule: (rule: string) => call<Settings>("agent_allow_rule", { rule }),
  agentAllowedRules: () => call<string[]>("agent_allowed_rules"),
  agentRestart: () => call<void>("agent_restart"),
};

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return String(e);
}
