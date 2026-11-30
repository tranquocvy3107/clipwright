import { Download, ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { Badge } from "@/components/ui/primitives";
import { sendToSubject } from "@/features/agent/threads";
import { api, errorMessage } from "@/lib/api";

export interface CatalogSkill {
  id: string;
  name: string;
  repo: string;
  license: string;
  kind: "skill" | "plugin";
  tags: string[];
}

/** Curated community skills relevant to short-video production (checked 2026-11-30). */
export const CATALOG: CatalogSkill[] = [
  { id: "remotion", name: "Remotion Agent Skills", repo: "remotion-dev/skills", license: "Remotion", kind: "skill", tags: ["code", "render"] },
  { id: "hyperframes", name: "HyperFrames", repo: "heygen-com/hyperframes", license: "Apache-2.0", kind: "skill", tags: ["html", "render"] },
  { id: "shotcraft", name: "video-shotcraft", repo: "Vincentwei1021/video-shotcraft", license: "Apache-2.0", kind: "skill", tags: ["shots", "product"] },
  { id: "rea-video", name: "rea-video", repo: "JuneYaooo/rea-video", license: "Apache-2.0", kind: "plugin", tags: ["analysis"] },
  { id: "claude-video", name: "claude-video (watch)", repo: "bradautomates/claude-video", license: "MIT", kind: "plugin", tags: ["analysis"] },
  { id: "ffmpeg-skill", name: "ffmpeg-skill", repo: "kajisho5/ffmpeg-skill", license: "MIT", kind: "skill", tags: ["ffmpeg", "captions"] },
  { id: "tiktok-skills", name: "tiktok-video-skills", repo: "iart-ai/tiktok-video-skills", license: "MIT", kind: "skill", tags: ["hooks", "captions"] },
];

export function SkillCatalog({
  open,
  onOpenChange,
  onInstalling,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onInstalling: () => void;
}) {
  const { t } = useTranslation();

  const install = async (skill: CatalogSkill) => {
    try {
      await sendToSubject("", t("catalog.installPrompt", { name: skill.name, repo: skill.repo, id: skill.id }), [], t("knowledge.agentThreadTitle"));
      onOpenChange(false);
      onInstalling();
      toast.success(t("catalog.installing", { name: skill.name }));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={t("catalog.title")} description={t("catalog.description")} className="w-[min(680px,calc(100vw-48px))]">
        <div className="space-y-2">
          {CATALOG.map((s) => (
            <div key={s.id} className="flex items-start gap-3 rounded-xl border border-border bg-background p-3.5">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-[13px] font-semibold">{s.name}</p>
                  <Badge>{s.license}</Badge>
                  {s.kind === "plugin" && <Badge tone="info">plugin</Badge>}
                </div>
                <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{t(`catalog.items.${s.id}`)}</p>
                <p className="mt-1 font-mono text-[11px] text-faint">github.com/{s.repo}</p>
              </div>
              <div className="flex shrink-0 flex-col gap-1.5">
                <Button size="sm" variant="primary" onClick={() => install(s)}>
                  <Download /> {t("catalog.install")}
                </Button>
                <Button size="sm" variant="subtle" onClick={() => api.openUrl(`https://github.com/${s.repo}`)}>
                  <ExternalLink /> GitHub
                </Button>
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
