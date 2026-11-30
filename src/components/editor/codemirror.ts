import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { yamlFrontmatter } from "@codemirror/lang-yaml";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

// Colors come from CSS variables so one theme serves both light and dark mode.
export const clipwrightTheme = EditorView.theme({
  "&": { color: "var(--foreground)", backgroundColor: "transparent" },
  ".cm-content": { padding: "14px 0", caretColor: "var(--accent)" },
  ".cm-line": { padding: "0 18px" },
  ".cm-gutters": { backgroundColor: "transparent" },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 10px 0 14px", minWidth: "36px" },
  ".cm-foldPlaceholder": { backgroundColor: "var(--surface-3)", border: "none", color: "var(--muted)" },
  ".cm-tooltip": { backgroundColor: "var(--surface)", border: "1px solid var(--border)", borderRadius: "8px" },
  ".cm-panels": { backgroundColor: "var(--surface-2)", color: "var(--foreground)" },
  ".cm-searchMatch": { backgroundColor: "color-mix(in oklch, var(--warning) 30%, transparent)" },
  ".cm-changedLine": { backgroundColor: "color-mix(in oklch, var(--success) 10%, transparent) !important" },
  ".cm-changedText": { backgroundColor: "color-mix(in oklch, var(--success) 26%, transparent) !important" },
  ".cm-deletedChunk": { backgroundColor: "color-mix(in oklch, var(--danger) 10%, transparent) !important" },
  ".cm-deletedChunk .cm-deletedText, .cm-deletedChunk del": {
    backgroundColor: "color-mix(in oklch, var(--danger) 24%, transparent) !important",
    textDecoration: "none",
  },
});

export const clipwrightHighlight = syntaxHighlighting(
  HighlightStyle.define([
    { tag: t.heading1, fontWeight: "700", fontSize: "1.25em", color: "var(--foreground)" },
    { tag: t.heading2, fontWeight: "700", fontSize: "1.12em", color: "var(--foreground)" },
    { tag: [t.heading3, t.heading4, t.heading5, t.heading6], fontWeight: "650", color: "var(--foreground)" },
    { tag: t.strong, fontWeight: "700" },
    { tag: t.emphasis, fontStyle: "italic" },
    { tag: t.strikethrough, textDecoration: "line-through" },
    { tag: [t.link, t.url], color: "var(--accent-text)" },
    { tag: [t.monospace], color: "var(--info)" },
    { tag: [t.quote], color: "var(--muted)", fontStyle: "italic" },
    { tag: [t.processingInstruction, t.meta, t.contentSeparator], color: "var(--faint)" },
    { tag: [t.keyword, t.atom, t.bool], color: "var(--accent-text)" },
    { tag: [t.string, t.special(t.string)], color: "var(--success)" },
    { tag: [t.number], color: "var(--warning)" },
    { tag: [t.comment], color: "var(--faint)", fontStyle: "italic" },
    { tag: [t.propertyName, t.attributeName], color: "var(--info)" },
  ]),
);

// Skills start with YAML frontmatter (name, description); parse it as YAML, not a setext heading.
export const markdownSupport = yamlFrontmatter({ content: markdown({ base: markdownLanguage, codeLanguages: languages }) });

export const baseExtensions = [clipwrightTheme, clipwrightHighlight, EditorView.lineWrapping];
