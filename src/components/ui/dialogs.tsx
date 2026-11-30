import * as React from "react";
import { useTranslation } from "react-i18next";
import { create } from "zustand";
import { Button } from "./button";
import { Dialog, DialogContent } from "./overlay";
import { Input } from "./primitives";

type Request =
  | {
      kind: "confirm";
      title: string;
      description?: React.ReactNode;
      confirmLabel?: string;
      danger?: boolean;
      resolve: (v: boolean) => void;
    }
  | {
      kind: "prompt";
      title: string;
      description?: React.ReactNode;
      label?: string;
      placeholder?: string;
      defaultValue?: string;
      confirmLabel?: string;
      validate?: (v: string) => string | null;
      resolve: (v: string | null) => void;
    };

const useDialogs = create<{ current: Request | null; set: (r: Request | null) => void }>((set) => ({
  current: null,
  set: (current) => set({ current }),
}));

export function confirmDialog(opts: Omit<Extract<Request, { kind: "confirm" }>, "kind" | "resolve">): Promise<boolean> {
  return new Promise((resolve) => useDialogs.getState().set({ kind: "confirm", ...opts, resolve }));
}

export function promptDialog(opts: Omit<Extract<Request, { kind: "prompt" }>, "kind" | "resolve">): Promise<string | null> {
  return new Promise((resolve) => useDialogs.getState().set({ kind: "prompt", ...opts, resolve }));
}

export function DialogHost() {
  const { t } = useTranslation();
  const current = useDialogs((s) => s.current);
  const set = useDialogs((s) => s.set);
  const [value, setValue] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (current?.kind === "prompt") {
      setValue(current.defaultValue ?? "");
      setError(null);
    }
  }, [current]);

  if (!current) return null;

  const close = (result: boolean | string | null) => {
    if (current.kind === "confirm") current.resolve(result === true);
    else current.resolve(typeof result === "string" ? result : null);
    set(null);
  };

  const submitPrompt = () => {
    if (current.kind !== "prompt") return;
    const v = value.trim();
    const problem = current.validate?.(v) ?? (v ? null : t("common.required"));
    if (problem) {
      setError(problem);
      return;
    }
    close(v);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && close(current.kind === "confirm" ? false : null)}>
      <DialogContent
        title={current.title}
        description={current.description}
        className="w-[min(440px,calc(100vw-48px))]"
        footer={
          <>
            <Button variant="ghost" onClick={() => close(current.kind === "confirm" ? false : null)}>
              {t("common.cancel")}
            </Button>
            {current.kind === "confirm" ? (
              <Button variant={current.danger ? "danger" : "primary"} onClick={() => close(true)} autoFocus>
                {current.confirmLabel ?? t("common.confirm")}
              </Button>
            ) : (
              <Button variant="primary" onClick={submitPrompt}>
                {current.confirmLabel ?? t("common.ok")}
              </Button>
            )}
          </>
        }
      >
        {current.kind === "prompt" && (
          <form
            className="space-y-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              submitPrompt();
            }}
          >
            {current.label && <p className="text-xs font-medium">{current.label}</p>}
            <Input
              autoFocus
              value={value}
              placeholder={current.placeholder}
              onChange={(e) => {
                setValue(e.target.value);
                setError(null);
              }}
            />
            {error && <p className="text-xs text-danger">{error}</p>}
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
