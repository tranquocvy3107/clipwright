import { convertFileSrc } from "@tauri-apps/api/core";

export const VIDEO_EXTS = ["mp4", "mov", "m4v", "webm", "mkv", "avi"];
export const IMAGE_EXTS = ["png", "jpg", "jpeg", "webp", "gif", "bmp"];
export const AUDIO_EXTS = ["mp3", "wav", "m4a", "aac", "flac", "ogg"];

export function extOf(path: string): string {
  const name = basename(path);
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(i + 1).toLowerCase() : "";
}

export function basename(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? "";
}

export function dirname(path: string): string {
  const parts = path.split("/").filter(Boolean);
  parts.pop();
  return parts.join("/");
}

export function joinRel(...parts: string[]): string {
  return parts
    .flatMap((p) => p.split("/"))
    .filter(Boolean)
    .join("/");
}

export function isVideo(path: string) {
  return VIDEO_EXTS.includes(extOf(path));
}

export function isImage(path: string) {
  return IMAGE_EXTS.includes(extOf(path));
}

export function isAudio(path: string) {
  return AUDIO_EXTS.includes(extOf(path));
}

export function isMarkdown(path: string) {
  return ["md", "markdown"].includes(extOf(path));
}

/** Absolute OS path for a workspace-relative path. */
export function absPath(root: string, rel: string, separator = "/"): string {
  if (!rel) return root;
  const cleanRoot = root.replace(/[\\/]+$/, "");
  return `${cleanRoot}${separator}${rel.split("/").join(separator)}`;
}

/** URL the webview can load for a local file (Tauri asset protocol). */
export function fileUrl(absolute: string): string {
  return convertFileSrc(absolute);
}

export function mediaUrl(root: string, rel: string, separator = "/"): string {
  return fileUrl(absPath(root, rel, separator));
}
