import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

const components: Components = {
  a: ({ href, children }) => (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault();
        if (href && /^https?:\/\//.test(href)) void api.openUrl(href);
      }}
    >
      {children}
    </a>
  ),
  // Remote images are blocked by the CSP; show the alt text instead of a broken image.
  img: ({ alt }) => <span className="text-muted italic">[{alt || "image"}]</span>,
};

export function MarkdownView({ source, className }: { source: string; className?: string }) {
  return (
    <div className={cn("prose-cw selectable", className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {source}
      </ReactMarkdown>
    </div>
  );
}
