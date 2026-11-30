import { unifiedMergeView } from "@codemirror/merge";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import CodeMirror from "@uiw/react-codemirror";
import * as React from "react";
import { baseExtensions, markdownSupport } from "./codemirror";

/** Read-only unified diff: `newText` with removed lines from `oldText` interleaved. */
export function DiffView({ oldText, newText, markdown = true }: { oldText: string; newText: string; markdown?: boolean }) {
  const extensions = React.useMemo(
    () => [
      ...baseExtensions,
      ...(markdown ? [markdownSupport] : []),
      EditorView.editable.of(false),
      EditorState.readOnly.of(true),
      unifiedMergeView({ original: oldText, mergeControls: false, highlightChanges: true, gutter: true }),
    ],
    [oldText, markdown],
  );
  return (
    <CodeMirror
      value={newText}
      extensions={extensions}
      theme="none"
      height="100%"
      className="h-full"
      editable={false}
      basicSetup={{ lineNumbers: true, foldGutter: false, highlightActiveLine: false, highlightActiveLineGutter: false }}
    />
  );
}
