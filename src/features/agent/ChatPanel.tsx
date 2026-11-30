import { useQueryClient } from "@tanstack/react-query";
import { Bot, Check, ChevronDown, CircleStop, History, MessageSquarePlus, MoreHorizontal, Paperclip, Pencil, Send, Trash2, X } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { confirmDialog, promptDialog } from "@/components/ui/dialogs";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, MenuLabel, Tip } from "@/components/ui/overlay";
import { Spinner } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/api";
import { currentLocale } from "@/lib/i18n";
import type { ImageInput } from "@/lib/types";
import { cn, relativeTime } from "@/lib/utils";
import { useAgent } from "@/stores/agent";
import { useApp } from "@/stores/app";
import { MessageList } from "./MessageList";
import { sendToSubject, startNewThread, useSubjectThreads } from "./threads";

export interface Suggestion {
  label: string;
  prompt: string;
}

export function ChatPanel({
  subject,
  title,
  suggestions = [],
  className,
}: {
  subject: string;
  title?: string;
  suggestions?: Suggestion[];
  className?: string;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { threads, current, select } = useSubjectThreads(subject);
  const view = useAgent((s) => (current ? s.threads[current.id] : undefined));
  const busy = useAgent((s) => (current ? s.busy[current.id] : false));
  const settings = useApp((s) => s.settings);
  const running = Boolean(busy || view?.running);

  const send = async (text: string, images: ImageInput[]) => {
    try {
      await sendToSubject(subject, text, images, title);
    } catch (e) {
      toast.error(t("agent.sendFailed"), { description: errorMessage(e) });
    }
  };

  const stop = async () => {
    if (!current) return;
    try {
      await api.agentStop(current.id);
      useAgent.getState().setBusy(current.id, false);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const rename = async () => {
    if (!current) return;
    const name = await promptDialog({ title: t("agent.renameThread"), defaultValue: current.title });
    if (!name) return;
    await api.agentThreadRename(current.id, name);
    await qc.invalidateQueries({ queryKey: ["threads"] });
  };

  const remove = async () => {
    if (!current) return;
    if (!(await confirmDialog({ title: t("agent.deleteThread"), description: t("agent.deleteThreadHint"), danger: true, confirmLabel: t("common.delete") })))
      return;
    await api.agentThreadDelete(current.id);
    useAgent.getState().forget(current.id);
    select(null);
    await qc.invalidateQueries({ queryKey: ["threads"] });
  };

  const mode = settings?.agent.permissionMode ?? "standard";

  return (
    <div className={cn("flex h-full min-h-0 flex-col bg-surface", className)}>
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-border px-2">
        <Menu>
          <MenuTrigger asChild>
            <button className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-surface-2">
              <Bot className="size-4 shrink-0 text-accent" />
              <span className="truncate text-[13px] font-semibold">{current?.title || t("agent.newThread")}</span>
              <ChevronDown className="size-3.5 shrink-0 text-faint" />
            </button>
          </MenuTrigger>
          <MenuContent className="w-72">
            <MenuItem onSelect={() => startNewThread(subject)}>
              <MessageSquarePlus /> {t("agent.newThread")}
            </MenuItem>
            {threads.length > 0 && <MenuSeparator />}
            {threads.length > 0 && <MenuLabel>{t("agent.history")}</MenuLabel>}
            {threads.slice(0, 12).map((th) => (
              <MenuItem key={th.id} onSelect={() => select(th.id)}>
                {current?.id === th.id ? <Check /> : <History />}
                <span className="min-w-0 flex-1 truncate">{th.title || t("agent.untitled")}</span>
                <span className="shrink-0 text-[11px] text-faint">{relativeTime(th.updatedAt, currentLocale())}</span>
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>
        {running && <Spinner className="size-3.5 text-accent" />}
        <Tip label={t("agent.newThread")}>
          <Button size="icon-sm" variant="subtle" onClick={() => startNewThread(subject)}>
            <MessageSquarePlus />
          </Button>
        </Tip>
        <Menu>
          <MenuTrigger asChild>
            <Button size="icon-sm" variant="subtle" disabled={!current}>
              <MoreHorizontal />
            </Button>
          </MenuTrigger>
          <MenuContent align="end">
            <MenuItem onSelect={rename}>
              <Pencil /> {t("agent.renameThread")}
            </MenuItem>
            <MenuItem onSelect={() => useApp.getState().openSettings("agent")}>
              <Bot /> {t("agent.settings")}
            </MenuItem>
            <MenuSeparator />
            <MenuItem danger onSelect={remove}>
              <Trash2 /> {t("agent.deleteThread")}
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>

      <MessageList
        view={current ? view : undefined}
        running={running}
        onSend={(text) => send(text, [])}
        empty={
          <div className="flex h-full flex-col justify-end gap-3 p-4">
            <div className="space-y-1.5">
              <p className="text-[13px] font-semibold">{t("agent.emptyTitle")}</p>
              <p className="text-[12.5px] leading-relaxed text-muted">{t("agent.emptyBody")}</p>
            </div>
            {suggestions.length > 0 && (
              <div className="flex flex-col gap-1.5">
                {suggestions.map((s) => (
                  <button
                    key={s.label}
                    onClick={() => send(s.prompt, [])}
                    className="rounded-lg border border-border bg-background px-3 py-2 text-left text-[12.5px] transition-colors hover:border-border-strong hover:bg-surface-2"
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        }
      />

      <Composer running={running} onSend={send} onStop={stop} modeLabel={t(`settings.agent.modes.${mode}`)} model={view?.model} />
    </div>
  );
}

function Composer({
  running,
  onSend,
  onStop,
  modeLabel,
  model,
}: {
  running: boolean;
  onSend: (text: string, images: ImageInput[]) => Promise<void>;
  onStop: () => void;
  modeLabel: string;
  model?: string;
}) {
  const { t } = useTranslation();
  const [text, setText] = React.useState("");
  const [images, setImages] = React.useState<(ImageInput & { url: string })[]>([]);
  const ref = React.useRef<HTMLTextAreaElement>(null);

  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(200, Math.max(40, el.scrollHeight))}px`;
  }, [text]);

  const submit = async () => {
    const value = text.trim();
    if ((!value && images.length === 0) || running) return;
    const payload = images.map(({ mediaType, data }) => ({ mediaType, data }));
    setText("");
    setImages([]);
    await onSend(value, payload);
  };

  const onPaste = (e: React.ClipboardEvent) => {
    const files = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
    if (files.length === 0) return;
    e.preventDefault();
    for (const file of files.slice(0, 6)) {
      const reader = new FileReader();
      reader.onload = () => {
        const url = String(reader.result);
        const data = url.split(",")[1] ?? "";
        const mediaType = (["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type) ? file.type : "image/png") as ImageInput["mediaType"];
        setImages((prev) => [...prev, { mediaType, data, url }]);
      };
      reader.readAsDataURL(file);
    }
  };

  return (
    <div className="shrink-0 border-t border-border p-2.5">
      <div className="rounded-xl border border-border bg-background shadow-sm transition-colors focus-within:border-border-strong">
        {images.length > 0 && (
          <div className="flex flex-wrap gap-1.5 px-2.5 pt-2.5">
            {images.map((img, i) => (
              <div key={i} className="group relative size-14 overflow-hidden rounded-md border border-border">
                <img src={img.url} alt="" className="size-full object-cover" />
                <button
                  onClick={() => setImages((prev) => prev.filter((_, j) => j !== i))}
                  className="absolute top-0.5 right-0.5 rounded bg-black/60 p-0.5 text-white opacity-0 transition-opacity group-hover:opacity-100"
                >
                  <X className="size-3" />
                </button>
              </div>
            ))}
          </div>
        )}
        <textarea
          ref={ref}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPaste={onPaste}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            } else if (e.key === "Escape" && running) {
              onStop();
            }
          }}
          rows={1}
          placeholder={t("agent.placeholder")}
          className="block w-full resize-none bg-transparent px-3 pt-2.5 pb-1 text-[13px] leading-relaxed outline-none placeholder:text-faint"
        />
        <div className="flex items-center justify-between gap-2 px-2 pb-2">
          <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-faint">
            <Tip label={t("agent.pasteHint")}>
              <span className="flex items-center">
                <Paperclip className="size-3.5" />
              </span>
            </Tip>
            <span className="truncate">
              {model ? `${model} · ` : ""}
              {modeLabel}
            </span>
          </div>
          {running ? (
            <Button size="sm" variant="secondary" onClick={onStop}>
              <CircleStop className="text-danger" /> {t("agent.stop")}
            </Button>
          ) : (
            <Button size="icon-sm" variant="primary" disabled={!text.trim() && images.length === 0} onClick={() => void submit()}>
              <Send />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
