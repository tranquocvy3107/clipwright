import { Group, Panel, Separator } from "react-resizable-panels";
import type * as React from "react";
import { cn } from "@/lib/utils";

export { Group as PanelGroup, Panel };

export function ResizeHandle({ className, vertical = false }: { className?: string; vertical?: boolean }) {
  return (
    <Separator
      className={cn(
        "group relative shrink-0 bg-border outline-none transition-colors data-[separator=hover]:bg-accent/60 data-[separator=active]:bg-accent",
        vertical ? "h-px w-full" : "h-full w-px",
        className,
      )}
    >
      <span className={cn("absolute", vertical ? "inset-x-0 -top-1 -bottom-1" : "inset-y-0 -left-1 -right-1")} />
    </Separator>
  );
}

export function PanelHeader({
  title,
  icon,
  actions,
  className,
}: {
  title: React.ReactNode;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border px-3", className)}>
      <div className="flex min-w-0 items-center gap-2 text-[13px] font-semibold [&_svg]:size-4 [&_svg]:text-muted">
        {icon}
        <span className="truncate">{title}</span>
      </div>
      {actions && <div className="flex shrink-0 items-center gap-0.5">{actions}</div>}
    </div>
  );
}
