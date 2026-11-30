import { RotateCcw, TriangleAlert } from "lucide-react";
import * as React from "react";
import i18n from "@/lib/i18n";
import { Button } from "./ui/button";

interface State {
  error: Error | null;
}

/** Keeps a crash in one view from blanking the whole window. */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("view crashed", error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
        <div className="flex size-11 items-center justify-center rounded-xl border border-danger/30 bg-danger/10 text-danger">
          <TriangleAlert className="size-5" />
        </div>
        <p className="text-sm font-semibold">{i18n.t("errors.viewCrashed")}</p>
        <pre className="selectable max-h-40 max-w-xl overflow-auto rounded-lg border border-border bg-surface-2 p-3 text-left font-mono text-[11.5px] whitespace-pre-wrap text-muted">
          {this.state.error.message}
        </pre>
        <Button onClick={() => this.setState({ error: null })}>
          <RotateCcw /> {i18n.t("common.retry")}
        </Button>
      </div>
    );
  }
}
