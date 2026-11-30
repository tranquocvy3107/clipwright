import { json } from "@codemirror/lang-json";
import { EditorView, keymap } from "@codemirror/view";
import CodeMirror from "@uiw/react-codemirror";
import * as React from "react";
import { baseExtensions, markdownSupport } from "./codemirror";

export function TextEditor({
  value,
  onChange,
  onSave,
  language = "markdown",
  readOnly = false,
  autoFocus = false,
}: {
  value: string;
  onChange?: (v: string) => void;
  onSave?: () => void;
  language?: "markdown" | "json" | "plain";
  readOnly?: boolean;
  autoFocus?: boolean;
}) {
  const saveRef = React.useRef(onSave);
  saveRef.current = onSave;

  const extensions = React.useMemo(() => {
    const ext = [
      ...baseExtensions,
      keymap.of([
        {
          key: "Mod-s",
          preventDefault: true,
          run: () => {
            saveRef.current?.();
            return true;
          },
        },
      ]),
    ];
    if (language === "markdown") ext.push(markdownSupport);
    if (language === "json") ext.push(json());
    if (readOnly) ext.push(EditorView.editable.of(false));
    return ext;
  }, [language, readOnly]);

  return (
    <CodeMirror
      value={value}
      onChange={onChange}
      extensions={extensions}
      theme="none"
      height="100%"
      className="h-full"
      autoFocus={autoFocus}
      readOnly={readOnly}
      basicSetup={{
        lineNumbers: true,
        foldGutter: false,
        highlightActiveLine: !readOnly,
        highlightActiveLineGutter: !readOnly,
        autocompletion: false,
        searchKeymap: true,
        bracketMatching: true,
      }}
    />
  );
}
