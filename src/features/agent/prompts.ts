import i18n from "@/lib/i18n";
import { formatShortTime } from "@/lib/utils";
import type { AnalysisSuggestion, LibraryEntry } from "@/lib/types";

export const FOCUS_AREAS = [
  "hook",
  "script",
  "editing",
  "motion",
  "visual",
  "typography",
  "audio",
  "voice",
  "product",
  "niche",
  "pacing",
  "cta",
] as const;

export function analysisPrompt(entry: LibraryEntry): string {
  return i18n.t("prompts.analysis", {
    title: entry.title,
    dir: entry.dir,
    transcript: entry.hasTranscript ? i18n.t("prompts.withTranscript") : "",
  });
}

export function learningPrompt(entry: LibraryEntry, areas: string[], note: string, picked: AnalysisSuggestion[]): string {
  const areaLabels = areas.map((a) => i18n.t(`areas.${a}`)).join(", ");
  const pickedLines = picked
    .map((s) => `- ${s.title}${s.time != null ? ` (@${formatShortTime(s.time)})` : ""}${s.detail ? `: ${s.detail}` : ""}`)
    .join("\n");
  return i18n.t("prompts.learning", {
    title: entry.title,
    dir: entry.dir,
    areas: areaLabels || i18n.t("prompts.allAreas"),
    picked: pickedLines ? `\n${i18n.t("prompts.picked")}\n${pickedLines}` : "",
    note: note.trim() ? `\n${i18n.t("prompts.note")} ${note.trim()}` : "",
  });
}

export function projectKickoffPrompt(projectDir: string): string {
  return i18n.t("prompts.kickoff", { dir: projectDir });
}
