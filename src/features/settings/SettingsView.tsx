import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, ExternalLink, FolderOpen, Info, Plus, RefreshCw, Settings2, Shield, Wrench, X } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { confirmDialog } from "@/components/ui/dialogs";
import { Select } from "@/components/ui/overlay";
import { Badge, Field, Input, Segmented, Switch, Textarea } from "@/components/ui/primitives";
import { CreateWorkspaceDialog } from "@/features/onboarding/Welcome";
import { useTools } from "@/hooks/queries";
import { api, errorMessage } from "@/lib/api";
import { setLanguage } from "@/lib/i18n";
import type { Language, PermissionMode, Settings, ThemePref, ToolInfo } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useApp, type SettingsSection } from "@/stores/app";

const REPO_URL = "https://github.com/tranquocvy3107/clipwright";

export function SettingsView() {
  const { t } = useTranslation();
  const section = useApp((s) => s.settingsSection);
  const settings = useApp((s) => s.settings);

  const sections: { id: SettingsSection; icon: React.ReactNode }[] = [
    { id: "general", icon: <Settings2 /> },
    { id: "workspace", icon: <FolderOpen /> },
    { id: "agent", icon: <Bot /> },
    { id: "tools", icon: <Wrench /> },
    { id: "about", icon: <Info /> },
  ];

  if (!settings) return null;

  return (
    <div className="flex h-full">
      <aside className="w-[220px] shrink-0 border-r border-border bg-surface px-3 py-5">
        <h1 className="px-2 pb-3 text-[15px] font-semibold">{t("nav.settings")}</h1>
        {sections.map((s) => (
          <button
            key={s.id}
            onClick={() => useApp.getState().openSettings(s.id)}
            className={cn(
              "flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-[13px] text-muted transition-colors hover:bg-surface-2 hover:text-foreground [&_svg]:size-4",
              section === s.id && "bg-surface-2 font-medium text-foreground",
            )}
          >
            {s.icon}
            {t(`settings.sections.${s.id}`)}
          </button>
        ))}
      </aside>
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[760px] px-10 py-8">
          {section === "general" && <GeneralSection settings={settings} />}
          {section === "workspace" && <WorkspaceSection />}
          {section === "agent" && <AgentSection settings={settings} />}
          {section === "tools" && <ToolsSection settings={settings} />}
          {section === "about" && <AboutSection />}
        </div>
      </div>
    </div>
  );
}

function useSaveSettings() {
  const { t } = useTranslation();
  return React.useCallback(
    async (next: Settings) => {
      useApp.getState().setSettings(next);
      try {
        const saved = await api.settingsSet(next);
        useApp.getState().setSettings(saved);
      } catch (e) {
        toast.error(t("settings.saveFailed"), { description: errorMessage(e) });
      }
    },
    [t],
  );
}

function SectionHeader({ title, description }: { title: string; description?: string }) {
  return (
    <div className="mb-6">
      <h2 className="text-[18px] font-semibold tracking-tight">{title}</h2>
      {description && <p className="mt-1 text-[13px] text-muted">{description}</p>}
    </div>
  );
}

function Row({ label, hint, children }: { label: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 border-b border-border py-4 last:border-b-0">
      <div className="min-w-0">
        <p className="text-[13px] font-medium">{label}</p>
        {hint && <p className="mt-0.5 text-[12px] text-muted">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="rounded-xl border border-border bg-surface px-5 shadow-sm">{children}</div>;
}

function GeneralSection({ settings }: { settings: Settings }) {
  const { t } = useTranslation();
  const save = useSaveSettings();
  return (
    <>
      <SectionHeader title={t("settings.sections.general")} description={t("settings.generalHint")} />
      <Card>
        <Row label={t("settings.language")} hint={t("settings.languageHint")}>
          <Segmented<Language>
            value={settings.language}
            onChange={(language) => {
              setLanguage(language);
              void save({ ...settings, language });
            }}
            options={[
              { value: "vi", label: "Tiếng Việt" },
              { value: "en", label: "English" },
            ]}
          />
        </Row>
        <Row label={t("settings.themeLabel")}>
          <Segmented<ThemePref>
            value={settings.theme}
            onChange={(theme) => void save({ ...settings, theme })}
            options={[
              { value: "system", label: t("settings.theme.system") },
              { value: "light", label: t("settings.theme.light") },
              { value: "dark", label: t("settings.theme.dark") },
            ]}
          />
        </Row>
      </Card>
    </>
  );
}

function WorkspaceSection() {
  const { t } = useTranslation();
  const workspace = useApp((s) => s.workspace);
  const settings = useApp((s) => s.settings);
  const [createOpen, setCreateOpen] = React.useState(false);
  const qc = useQueryClient();

  const openOther = async (path?: string) => {
    const folder = path ?? (await api.pickFolder(t("onboarding.pickExisting")));
    if (!folder) return;
    try {
      const ws = await api.workspaceOpen(folder);
      useApp.getState().setWorkspace(ws);
      useApp.getState().setSettings(await api.settingsGet());
      await qc.invalidateQueries();
      toast.success(t("settings.workspace.opened", { name: ws.name }));
    } catch (e) {
      toast.error(t("onboarding.openFailed"), { description: errorMessage(e) });
    }
  };

  const repair = useMutation({
    mutationFn: api.workspaceRepair,
    onSuccess: (created) =>
      toast.success(created.length ? t("settings.workspace.repaired", { count: created.length }) : t("settings.workspace.nothingToRepair")),
  });

  if (!workspace) return null;
  return (
    <>
      <SectionHeader title={t("settings.sections.workspace")} description={t("settings.workspace.hint")} />
      <Card>
        <Row label={workspace.name} hint={<span className="break-all">{workspace.root}</span>}>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => api.reveal("")}>
              <FolderOpen /> {t("common.reveal")}
            </Button>
          </div>
        </Row>
        <Row label={t("settings.workspace.switch")} hint={t("settings.workspace.switchHint")}>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => openOther()}>
              {t("onboarding.open")}
            </Button>
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus /> {t("onboarding.create")}
            </Button>
          </div>
        </Row>
        <Row label={t("settings.workspace.repair")} hint={t("settings.workspace.repairHint")}>
          <Button size="sm" onClick={() => repair.mutate()} disabled={repair.isPending}>
            {t("settings.workspace.repairAction")}
          </Button>
        </Row>
        <Row label={t("settings.workspace.close")} hint={t("settings.workspace.closeHint")}>
          <Button
            size="sm"
            variant="outline"
            onClick={async () => {
              if (!(await confirmDialog({ title: t("settings.workspace.closeConfirm") }))) return;
              await api.workspaceClose();
              useApp.getState().setWorkspace(null);
              useApp.getState().setSettings(await api.settingsGet());
            }}
          >
            {t("settings.workspace.closeAction")}
          </Button>
        </Row>
      </Card>
      {(settings?.recentWorkspaces.length ?? 0) > 1 && (
        <div className="mt-6">
          <p className="mb-2 text-[12px] font-medium text-muted">{t("onboarding.recent")}</p>
          <Card>
            {settings!.recentWorkspaces
              .filter((r) => r !== workspace.root)
              .map((r) => (
                <Row key={r} label={r.split(/[\\/]/).pop()} hint={r}>
                  <Button size="sm" variant="ghost" onClick={() => openOther(r)}>
                    {t("common.open")}
                  </Button>
                </Row>
              ))}
          </Card>
        </div>
      )}
      <CreateWorkspaceDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={async (ws) => {
          useApp.getState().setWorkspace(ws);
          await qc.invalidateQueries();
        }}
      />
    </>
  );
}

const CRAFT_MCP = ["effectcraft", "soundcraft", "photocraft", "vectorcraft", "texturecraft", "materialcraft"];

function AgentSection({ settings }: { settings: Settings }) {
  const { t } = useTranslation();
  const save = useSaveSettings();
  const { data: tools } = useTools();
  const agent = settings.agent;
  const [rule, setRule] = React.useState("");
  const [prompt, setPrompt] = React.useState(agent.appendPrompt);
  const [model, setModel] = React.useState(agent.model);

  const update = (patch: Partial<Settings["agent"]>) => save({ ...settings, agent: { ...agent, ...patch } });

  return (
    <>
      <SectionHeader title={t("settings.sections.agent")} description={t("settings.agent.hint")} />
      <Card>
        <Row label={t("settings.agent.model")} hint={t("settings.agent.modelHint")}>
          <Input
            className="w-56"
            value={model}
            placeholder={t("settings.agent.modelPlaceholder")}
            onChange={(e) => setModel(e.target.value)}
            onBlur={() => model !== agent.model && void update({ model: model.trim() })}
          />
        </Row>
        <Row label={t("settings.agent.permission")} hint={t(`settings.agent.permissionHint.${agent.permissionMode}`)}>
          <Select<PermissionMode>
            className="w-56"
            value={agent.permissionMode}
            onChange={async (permissionMode) => {
              if (
                permissionMode === "full" &&
                !(await confirmDialog({
                  title: t("settings.agent.fullConfirmTitle"),
                  description: t("settings.agent.fullConfirmBody"),
                  danger: true,
                  confirmLabel: t("settings.agent.fullConfirmAction"),
                }))
              )
                return;
              await update({ permissionMode });
              await api.agentRestart();
            }}
            options={[
              { value: "standard", label: t("settings.agent.modes.standard") },
              { value: "auto", label: t("settings.agent.modes.auto") },
              { value: "full", label: t("settings.agent.modes.full") },
            ]}
          />
        </Row>
      </Card>

      <h3 className="mt-8 mb-2 flex items-center gap-2 text-[13px] font-semibold">
        <Shield className="size-4 text-muted" /> {t("settings.agent.rules")}
      </h3>
      <p className="mb-3 text-[12px] text-muted">{t("settings.agent.rulesHint")}</p>
      <Card>
        <div className="flex flex-wrap gap-1.5 py-4">
          {agent.extraAllow.length === 0 && <span className="text-[12px] text-faint">{t("settings.agent.noRules")}</span>}
          {agent.extraAllow.map((r) => (
            <span key={r} className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-surface-2 pr-1 pl-2.5 font-mono text-[11.5px]">
              {r}
              <button
                className="rounded p-0.5 text-faint hover:bg-surface-3 hover:text-foreground"
                onClick={() => void update({ extraAllow: agent.extraAllow.filter((x) => x !== r) })}
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
        <form
          className="flex gap-2 border-t border-border py-4"
          onSubmit={(e) => {
            e.preventDefault();
            const r = rule.trim();
            if (!r || agent.extraAllow.includes(r)) return;
            void update({ extraAllow: [...agent.extraAllow, r] });
            setRule("");
          }}
        >
          <Input value={rule} onChange={(e) => setRule(e.target.value)} placeholder="Bash(magick *)" className="font-mono" />
          <Button type="submit">{t("common.add")}</Button>
        </form>
      </Card>

      <h3 className="mt-8 mb-2 text-[13px] font-semibold">{t("settings.agent.craft")}</h3>
      <p className="mb-3 text-[12px] text-muted">{t("settings.agent.craftHint")}</p>
      <Card>
        {CRAFT_MCP.map((id) => {
          const tool = tools?.find((x) => x.id === id);
          return (
            <Row
              key={id}
              label={tool?.name ?? id}
              hint={tool?.path ? tool.version ?? tool.path : t("settings.tools.notFound")}
            >
              <Switch
                checked={agent.craftMcp.includes(id)}
                disabled={!tool?.path}
                onCheckedChange={async (on) => {
                  await update({ craftMcp: on ? [...agent.craftMcp, id] : agent.craftMcp.filter((x) => x !== id) });
                  await api.agentRestart();
                }}
              />
            </Row>
          );
        })}
      </Card>

      <h3 className="mt-8 mb-2 text-[13px] font-semibold">{t("settings.agent.prompt")}</h3>
      <Textarea
        rows={5}
        value={prompt}
        placeholder={t("settings.agent.promptPlaceholder")}
        onChange={(e) => setPrompt(e.target.value)}
        onBlur={() => prompt !== agent.appendPrompt && void update({ appendPrompt: prompt })}
      />
      <p className="mt-1.5 text-[12px] text-muted">{t("settings.agent.promptHint")}</p>
    </>
  );
}

function ToolsSection({ settings }: { settings: Settings }) {
  const { t } = useTranslation();
  const save = useSaveSettings();
  const qc = useQueryClient();
  const { data: tools, isFetching } = useTools();
  const refresh = useMutation({
    mutationFn: api.toolsRefresh,
    onSuccess: (list) => qc.setQueryData(["tools"], list),
  });
  const groups: ToolInfo["group"][] = ["agent", "media", "system", "craft"];

  return (
    <>
      <div className="flex items-start justify-between gap-4">
        <SectionHeader title={t("settings.sections.tools")} description={t("settings.tools.hint")} />
        <Button size="sm" onClick={() => refresh.mutate()} disabled={refresh.isPending || isFetching}>
          <RefreshCw className={refresh.isPending ? "animate-spin" : ""} /> {t("settings.tools.refresh")}
        </Button>
      </div>
      {groups.map((g) => (
        <div key={g} className="mb-6">
          <p className="mb-2 text-[12px] font-medium text-muted">{t(`settings.tools.groups.${g}`)}</p>
          <Card>
            {(tools ?? [])
              .filter((x) => x.group === g)
              .map((tool) => (
                <ToolRow
                  key={tool.id}
                  tool={tool}
                  override={settings.toolPaths[tool.id] ?? ""}
                  onOverride={(value) => {
                    const toolPaths = { ...settings.toolPaths };
                    if (value.trim()) toolPaths[tool.id] = value.trim();
                    else delete toolPaths[tool.id];
                    void save({ ...settings, toolPaths }).then(() => qc.invalidateQueries({ queryKey: ["tools"] }));
                  }}
                />
              ))}
          </Card>
        </div>
      ))}
      <div className="mb-6">
        <p className="mb-2 text-[12px] font-medium text-muted">{t("settings.tools.whisper")}</p>
        <Card>
          <div className="py-4">
            <Field label={t("settings.tools.whisperModel")} hint={t("settings.tools.whisperHint")}>
              <div className="flex gap-2">
                <Input value={settings.whisperModel} readOnly placeholder="ggml-large-v3-turbo-q5_0.bin" />
                <Button
                  onClick={async () => {
                    const files = await api.pickFiles({ title: t("settings.tools.whisperModel"), filters: [{ name: "ggml", extensions: ["bin"] }] });
                    if (files[0]) void save({ ...settings, whisperModel: files[0] });
                  }}
                >
                  {t("common.browse")}
                </Button>
              </div>
            </Field>
          </div>
        </Card>
      </div>
    </>
  );
}

const LOGIN_TONE = { loggedIn: "success", loggedOut: "danger", unknown: "neutral" } as const;

/** Renders `backticked` parts of a translated hint as code (commands to type). */
function CommandText({ text }: { text: string }) {
  return text.split("`").map((part, i) =>
    i % 2 ? (
      <code key={i} className="rounded bg-surface-3 px-1 font-mono text-[11px] text-foreground">
        {part}
      </code>
    ) : (
      part
    ),
  );
}

function ToolRow({ tool, override, onOverride }: { tool: ToolInfo; override: string; onOverride: (v: string) => void }) {
  const { t } = useTranslation();
  const [editing, setEditing] = React.useState(false);
  return (
    <div className="border-b border-border py-3 last:border-b-0">
      <div className="flex items-center gap-3">
        <span className={cn("size-2 shrink-0 rounded-full", tool.path ? "bg-success" : tool.required ? "bg-danger" : "bg-border-strong")} />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-[13px] font-medium">
            {tool.name}
            {tool.required && <Badge>{t("settings.tools.required")}</Badge>}
            {tool.source === "override" && <Badge tone="info">{t("settings.tools.custom")}</Badge>}
            {tool.path && tool.login && <Badge tone={LOGIN_TONE[tool.login]}>{t(`settings.tools.login.${tool.login}`)}</Badge>}
          </p>
          <p className="truncate text-[11.5px] text-faint" title={tool.path ?? undefined}>
            {tool.path ? `${tool.version ?? ""}${tool.version ? " · " : ""}${tool.path}` : t("settings.tools.notFound")}
          </p>
          {tool.path && tool.login && tool.login !== "loggedIn" && (
            <p className="mt-0.5 text-[11.5px] text-muted">
              <CommandText text={t(`settings.tools.loginHint.${tool.id}`)} />
            </p>
          )}
        </div>
        <Button size="xs" variant="subtle" onClick={() => setEditing((v) => !v)}>
          {t("settings.tools.setPath")}
        </Button>
      </div>
      {editing && (
        <form
          className="mt-2 flex gap-2 pl-5"
          onSubmit={(e) => {
            e.preventDefault();
            onOverride(new FormData(e.currentTarget).get("path")?.toString() ?? "");
            setEditing(false);
          }}
        >
          <Input name="path" defaultValue={override} placeholder={t("settings.tools.pathPlaceholder")} className="font-mono text-[12px]" />
          <Button type="submit" size="md">
            {t("common.save")}
          </Button>
        </form>
      )}
    </div>
  );
}

function AboutSection() {
  const { t } = useTranslation();
  const { data: info } = useQuery({ queryKey: ["app-info"], queryFn: api.appInfo });
  return (
    <>
      <SectionHeader title={t("settings.sections.about")} />
      <Card>
        <Row label="Clipwright" hint={t("settings.about.tagline")}>
          <Badge tone="accent">v{info?.version ?? "…"}</Badge>
        </Row>
        <Row label={t("settings.about.platform")}>
          <span className="text-[12px] text-muted">
            {info?.platform} · {info?.arch}
          </span>
        </Row>
        <Row label={t("settings.about.data")} hint={<span className="break-all">{info?.dataDir}</span>}>
          <span />
        </Row>
        <Row label={t("settings.about.logs")} hint={<span className="break-all">{info?.logDir}</span>}>
          <span />
        </Row>
        <Row label={t("settings.about.source")} hint={REPO_URL}>
          <Button size="sm" onClick={() => api.openUrl(REPO_URL)}>
            <ExternalLink /> GitHub
          </Button>
        </Row>
        <Row label={t("settings.about.updates")} hint={t("settings.about.updatesHint")}>
          <Button size="sm" onClick={() => api.openUrl(`${REPO_URL}/releases`)}>
            {t("settings.about.releases")}
          </Button>
        </Row>
      </Card>
    </>
  );
}
