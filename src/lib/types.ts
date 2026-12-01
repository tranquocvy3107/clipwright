// Types mirroring the Rust backend (src-tauri/src). Keep in sync when commands change.

export interface AppInfo {
  name: string;
  version: string;
  platform: string;
  arch: string;
  configDir: string;
  dataDir: string;
  logDir: string;
}

export type Language = "vi" | "en";
export type ThemePref = "system" | "light" | "dark";
export type PermissionMode = "standard" | "auto" | "full";

export interface AgentSettings {
  model: string;
  permissionMode: PermissionMode;
  extraAllow: string[];
  appendPrompt: string;
  craftMcp: string[];
}

export interface Settings {
  language: Language;
  theme: ThemePref;
  lastWorkspace: string | null;
  recentWorkspaces: string[];
  toolPaths: Record<string, string>;
  agent: AgentSettings;
  whisperModel: string;
}

export interface ToolInfo {
  id: string;
  name: string;
  group: "agent" | "media" | "system" | "craft";
  bin: string;
  path: string | null;
  version: string | null;
  source: "override" | "path" | "known" | "registry" | null;
  required: boolean;
  /** Sign-in state of tools that need an account (Claude Code, Codex); null for the others. */
  login: "loggedIn" | "loggedOut" | "unknown" | null;
}

export interface JobInfo {
  id: string;
  kind: string;
  subject: string;
  status: "running" | "done" | "error";
  step: string;
  progress: number;
  message: string | null;
  error: string | null;
  startedAt: string;
}

export interface FolderInspect {
  exists: boolean;
  isDir: boolean;
  isEmpty: boolean;
  isWorkspace: boolean;
  isGit: boolean;
}

export interface HeadInfo {
  id: string;
  shortId: string;
  summary: string;
  branch: string | null;
}

export interface WorkspaceStats {
  library: number;
  analyzed: number;
  projects: number;
  skills: number;
  docs: number;
  changes: number;
}

export interface WorkspaceInfo {
  root: string;
  name: string;
  separator: string;
  created: string[];
  head: HeadInfo | null;
  stats: WorkspaceStats;
}

export interface TreeNode {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  modified: number;
  ext: string;
  children: TreeNode[] | null;
}

export interface FileChange {
  path: string;
  status: "added" | "modified" | "deleted" | "conflicted";
}

export interface CommitInfo {
  id: string;
  shortId: string;
  summary: string;
  message: string;
  author: string;
  time: number;
  tags: string[];
}

export interface CommitFile {
  path: string;
  status: "added" | "modified" | "deleted";
  additions: number;
  deletions: number;
}

export interface CommitDetail {
  commit: CommitInfo;
  files: CommitFile[];
}

export interface FileDiff {
  path: string;
  old: string | null;
  new: string | null;
  binary: boolean;
}

export interface TagInfo {
  name: string;
  commitId: string;
  message: string | null;
  time: number;
}

export interface MediaInfo {
  duration: number;
  width: number;
  height: number;
  fps: number;
  videoCodec: string | null;
  audioCodec: string | null;
  hasVideo: boolean;
  hasAudio: boolean;
  bitrate: number | null;
  size: number;
  rotation: number;
  format: string;
}

export interface Focus {
  areas: string[];
  note: string;
  at: string;
}

export interface LibraryEntry {
  id: string;
  title: string;
  sourceKind: "file" | "url";
  source: string;
  importedAt: string;
  video: string;
  media: MediaInfo | null;
  tags: string[];
  notes: string;
  sourceMeta: Record<string, unknown> | null;
  prep: { status: "none" | "running" | "done" | "error"; error: string | null; updatedAt: string | null };
  focus: Focus | null;
  dir: string;
  videoPath: string;
  thumb: string | null;
  hasAnalysis: boolean;
  hasSuggestions: boolean;
  hasLearnings: boolean;
  hasTranscript: boolean;
  hasManifest: boolean;
}

export interface LibraryPatch {
  title?: string;
  tags?: string[];
  notes?: string;
  focus?: Focus;
}

export interface Segment {
  start: number;
  end: number;
  text: string;
}

export interface Transcript {
  source: "subtitles" | "whisper";
  language: string | null;
  segments: Segment[];
}

export interface ManifestFrame {
  index: number;
  t: number;
  label: string;
  reason: "hook" | "shot" | "sample" | "end";
  shot: number;
  file: string;
}

export interface ManifestShot {
  index: number;
  start: number;
  end: number;
  duration: number;
}

export interface Manifest {
  id: string;
  title: string;
  video: string;
  media: MediaInfo;
  shotCount: number;
  averageShotSeconds: number;
  shots: ManifestShot[];
  frames: ManifestFrame[];
  sheets: { file: string; frames: number[] }[];
  audio: { hasAudio: boolean; loudness: { integrated: number; range: number; truePeak: number } | null };
  transcript: { file: string | null; source?: string; language?: string | null; segments?: number; note?: string | null };
  preparedAt: string;
}

export interface AnalysisSuggestion {
  id: string;
  area: string;
  title: string;
  detail?: string;
  time?: number | null;
}

export interface AnalysisJson {
  summary?: string;
  niche?: string;
  format?: string;
  suggestions?: AnalysisSuggestion[];
}

export interface ThreadMeta {
  id: string;
  subject: string;
  title: string;
  sessionId: string | null;
  createdAt: string;
  updatedAt: string;
  turns: number;
  totalCostUsd: number;
  lastError: string | null;
  model: string | null;
}

export interface AgentStatus {
  threadId: string;
  busy: boolean;
}

export interface ImageInput {
  mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
  data: string;
}

export interface ReviewDoc {
  version: number;
  media: string;
  annotations: unknown[];
  updatedAt: string | null;
}
