//! Embeds Claude Code as the production agent. Each chat thread maps to one Claude Code
//! session; while a thread is active a long-lived `claude -p` process speaks stream-json over
//! stdin/stdout. Stopping sends Claude Code's stream-json interrupt request, which ends the
//! turn, keeps the partial reply in the session and leaves the process ready for the next
//! message. If the process does not answer in time it is killed, and the next message resumes
//! the same session with `--resume`.

use std::collections::{HashMap, VecDeque};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use base64::Engine;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::ChildStdin;

use crate::error::{AppError, AppResult};
use crate::settings::{AgentSettings, Settings};
use crate::state::AppState;
use crate::tools::{self, ToolInfo};
use crate::util;

const MAX_STORED_STRING: usize = 12_000;

/// How long Stop waits for Claude Code to end the turn before killing the process.
const STOP_GRACE: Duration = Duration::from_secs(3);

const BASE_ALLOW: &[&str] = &[
    "Read",
    "Edit",
    "Write",
    "MultiEdit",
    "Glob",
    "Grep",
    "LS",
    "NotebookEdit",
    "TodoWrite",
    "Task",
    "Agent",
    "Skill",
    "WebSearch",
    "WebFetch",
    "Bash(ffmpeg *)",
    "Bash(ffprobe *)",
    "Bash(yt-dlp *)",
    "Bash(codex *)",
    "Bash(gemini *)",
    "Bash(whisper-cli *)",
    "Bash(node *)",
    "Bash(npm *)",
    "Bash(npx *)",
    "Bash(pnpm *)",
    "Bash(python *)",
    "Bash(python3 *)",
    "Bash(uv *)",
    "Bash(uvx *)",
    "Bash(ls)",
    "Bash(ls *)",
    "Bash(pwd)",
    "Bash(mkdir *)",
    "Bash(cp *)",
    "Bash(mv *)",
    "Bash(cat *)",
    "Bash(head *)",
    "Bash(tail *)",
    "Bash(wc *)",
    "Bash(find *)",
    "Bash(echo *)",
    "Bash(touch *)",
    "Bash(file *)",
    "Bash(du *)",
    "Bash(sort *)",
    "Bash(grep *)",
    "Bash(rg *)",
    "Bash(diff *)",
    "Bash(git status*)",
    "Bash(git diff*)",
    "Bash(git log*)",
    "Bash(git show*)",
    "Bash(git clone *)",
];

const DENY: &[&str] = &[
    "Bash(git commit*)",
    "Bash(git push*)",
    "Bash(git reset*)",
    "Bash(git checkout*)",
    "Bash(git restore*)",
    "Bash(git switch*)",
    "Bash(git rebase*)",
    "Bash(git merge*)",
    "Bash(git stash*)",
    "Bash(git clean*)",
    "Bash(git rm*)",
    "Bash(git add*)",
    "Bash(rm -rf /*)",
    "AskUserQuestion",
];

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ThreadMeta {
    pub id: String,
    /// Workspace-relative path the thread is about ("" = the whole workspace).
    pub subject: String,
    pub title: String,
    pub session_id: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub turns: u32,
    pub total_cost_usd: f64,
    pub last_error: Option<String>,
    pub model: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageInput {
    pub media_type: String,
    /// Base64 without a data: prefix.
    pub data: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentStatus {
    pub thread_id: String,
    pub busy: bool,
}

struct AgentProc {
    pid: u32,
    stdin: tokio::sync::Mutex<Option<ChildStdin>>,
    busy: AtomicBool,
    /// Set while a Stop request waits for the turn to end; marks that turn's `result`.
    interrupting: AtomicBool,
    /// Set once Clipwright kills the process: output still in its pipe is not a new turn.
    killed: AtomicBool,
    /// `total_cost_usd` of this process's previous `result` (Claude Code reports it cumulatively).
    last_total_cost: Mutex<f64>,
}

impl AgentProc {
    fn new(pid: u32, stdin: Option<ChildStdin>) -> Self {
        Self {
            pid,
            stdin: tokio::sync::Mutex::new(stdin),
            busy: AtomicBool::new(false),
            interrupting: AtomicBool::new(false),
            killed: AtomicBool::new(false),
            last_total_cost: Mutex::new(0.0),
        }
    }

    fn kill(&self) {
        self.killed.store(true, Ordering::SeqCst);
        kill_tree(self.pid);
    }

    /// Marks a turn as running when Claude Code starts one by itself, for example when a
    /// background task it launched (a long render) finishes after the previous `result`.
    /// Returns true when the process was idle, so the UI must be told.
    fn begin_turn(&self) -> bool {
        !self.killed.load(Ordering::SeqCst) && !self.busy.swap(true, Ordering::SeqCst)
    }
}

#[derive(Default)]
pub struct AgentManager {
    procs: Mutex<HashMap<String, Arc<AgentProc>>>,
}

impl AgentManager {
    fn get(&self, id: &str) -> Option<Arc<AgentProc>> {
        self.procs.lock().get(id).cloned()
    }

    fn insert(&self, id: &str, proc: Arc<AgentProc>) {
        if let Some(old) = self.procs.lock().insert(id.to_string(), proc) {
            old.kill();
        }
    }

    fn remove_if_same(&self, id: &str, pid: u32) {
        let mut procs = self.procs.lock();
        if procs.get(id).map(|p| p.pid) == Some(pid) {
            procs.remove(id);
        }
    }

    pub fn kill(&self, id: &str) {
        if let Some(p) = self.procs.lock().remove(id) {
            p.kill();
        }
    }

    pub fn kill_all(&self) {
        let procs: Vec<Arc<AgentProc>> = self.procs.lock().drain().map(|(_, p)| p).collect();
        for p in procs {
            p.kill();
        }
    }

    pub fn status(&self) -> Vec<AgentStatus> {
        self.procs
            .lock()
            .iter()
            .map(|(id, p)| AgentStatus {
                thread_id: id.clone(),
                busy: p.busy.load(Ordering::SeqCst),
            })
            .collect()
    }
}

#[cfg(windows)]
fn kill_tree(pid: u32) {
    if pid == 0 {
        return;
    }
    let _ = util::std_command("taskkill")
        .args(["/PID", &pid.to_string(), "/T", "/F"])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
}

#[cfg(unix)]
fn kill_tree(pid: u32) {
    if pid == 0 {
        return;
    }
    // The agent runs in its own process group (see `spawn`).
    unsafe {
        libc::kill(-(pid as i32), libc::SIGTERM);
    }
}

// ------------------------------------------------------------ thread storage

fn check_id(id: &str) -> AppResult<()> {
    if id.is_empty() || id.len() > 64 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
    {
        return Err(AppError::Invalid(format!("bad thread id: {id}")));
    }
    Ok(())
}

fn threads_dir(root: &Path) -> PathBuf {
    root.join(".clipwright").join("threads")
}

fn meta_path(root: &Path, id: &str) -> PathBuf {
    threads_dir(root).join(format!("{id}.json"))
}

fn events_path(root: &Path, id: &str) -> PathBuf {
    threads_dir(root).join(format!("{id}.jsonl"))
}

fn load_meta(root: &Path, id: &str) -> AppResult<ThreadMeta> {
    check_id(id)?;
    util::read_json(&meta_path(root, id)).map_err(|_| AppError::NotFound(format!("thread {id}")))
}

fn save_meta(root: &Path, meta: &ThreadMeta) -> AppResult<()> {
    util::write_json(&meta_path(root, &meta.id), meta)
}

fn update_meta(root: &Path, id: &str, f: impl FnOnce(&mut ThreadMeta)) {
    if let Ok(mut meta) = load_meta(root, id) {
        f(&mut meta);
        let _ = save_meta(root, &meta);
    }
}

/// Shortens huge strings (file dumps, base64 images) before storing or emitting events.
fn compact(v: &Value) -> Value {
    match v {
        Value::String(s) if s.len() > MAX_STORED_STRING => {
            let mut cut = MAX_STORED_STRING;
            while !s.is_char_boundary(cut) {
                cut -= 1;
            }
            Value::String(format!(
                "{}… [{} more characters]",
                &s[..cut],
                s.len() - cut
            ))
        }
        Value::Array(items) => Value::Array(items.iter().map(compact).collect()),
        Value::Object(map) => Value::Object(
            map.iter()
                .filter(|(k, _)| k.as_str() != "tool_use_result")
                .map(|(k, v)| (k.clone(), compact(v)))
                .collect(),
        ),
        other => other.clone(),
    }
}

fn append_event(root: &Path, id: &str, event: &Value) {
    let path = events_path(root, id);
    let line = format!("{}\n", event);
    let result = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .and_then(|mut f| f.write_all(line.as_bytes()));
    if let Err(e) = result {
        log::warn!("could not append agent event for {id}: {e}");
    }
}

fn emit(app: &AppHandle, thread_id: &str, event: Value) {
    let _ = app.emit(
        "agent://event",
        json!({ "threadId": thread_id, "event": event }),
    );
}

/// Tells the UI whether a thread's process is working on a turn (not stored in the transcript).
fn status_event(running: bool) -> Value {
    json!({ "type": "clipwright_status", "state": if running { "running" } else { "idle" } })
}

// ------------------------------------------------------------ process

fn allow_rules(agent: &AgentSettings, tools: &[ToolInfo]) -> Vec<String> {
    let mut rules: Vec<String> = BASE_ALLOW.iter().map(|s| s.to_string()).collect();
    for t in tools
        .iter()
        .filter(|t| t.group == "craft" && t.path.is_some())
    {
        rules.push(format!("Bash({} *)", t.bin));
    }
    for id in &agent.craft_mcp {
        rules.push(format!("mcp__{id}"));
    }
    rules.extend(
        agent
            .extra_allow
            .iter()
            .map(|r| r.trim().to_string())
            .filter(|r| !r.is_empty()),
    );
    let mut seen = std::collections::HashSet::new();
    rules.retain(|r| seen.insert(r.clone()));
    rules
}

fn mcp_config(agent: &AgentSettings, tools: &[ToolInfo], root: &Path) -> Value {
    let r = root.to_string_lossy().into_owned();
    let mut servers = serde_json::Map::new();
    for id in &agent.craft_mcp {
        let Some(path) = tools
            .iter()
            .find(|t| &t.id == id)
            .and_then(|t| t.path.clone())
        else {
            continue;
        };
        // Every server runs headless on stdio, confined to the workspace. PhotoCraft has no
        // `--headless` flag (headless is its default; `--bridge` selects the desktop app) and
        // exits with "unexpected argument" when given one.
        let args: Vec<&str> = match id.as_str() {
            "effectcraft" | "soundcraft" | "photocraft" | "vectorcraft" => vec![
                "mcp",
                "--automation-read-root",
                &r,
                "--automation-write-root",
                &r,
            ],
            "texturecraft" | "materialcraft" => vec!["mcp", "--read-root", &r, "--write-root", &r],
            _ => continue,
        };
        servers.insert(id.clone(), json!({ "command": path, "args": args }));
    }
    json!({ "mcpServers": servers })
}

fn system_prompt(
    root: &Path,
    meta: &ThreadMeta,
    settings: &Settings,
    tools: &[ToolInfo],
) -> String {
    let language = if settings.language == "en" {
        "English"
    } else {
        "Vietnamese (tiếng Việt)"
    };
    let subject = if meta.subject.is_empty() {
        "(the whole workspace)".to_string()
    } else {
        meta.subject.clone()
    };
    let tool_lines: Vec<String> = tools
        .iter()
        .filter(|t| t.path.is_some() && t.group != "system")
        .map(|t| match &t.version {
            Some(v) => format!("- {} — `{}` ({v})", t.name, t.bin),
            None => format!("- {} — `{}`", t.name, t.bin),
        })
        .collect();
    let mcp = if settings.agent.craft_mcp.is_empty() {
        String::new()
    } else {
        format!(
            "\nArtCraft MCP servers enabled: {}.\n",
            settings.agent.craft_mcp.join(", ")
        )
    };
    let extra = settings.agent.append_prompt.trim();
    format!(
        "# Clipwright\n\
You are the production agent inside Clipwright, a desktop studio where the user researches reference videos, \
maintains versioned skills and rules, and produces and reviews short vertical videos (TikTok, Reels, Shorts) that \
weave affiliate products into genuinely engaging content.\n\n\
## Context\n\
- Workspace root (your working directory): {root}\n\
- Current subject: {subject}\n\
- Reply in {language} unless the user writes in another language. Be concise and concrete.\n\n\
## Rules\n\
- Follow AGENTS.md and the skills in .claude/skills: they are the user's versioned know-how. Prefer them over improvising.\n\
- Never run git commands that change history or the index (commit, add, push, reset, checkout, restore, stash, merge, rebase). \
The user reviews and commits every change in Clipwright. Read-only git (status, diff, log, show) is fine.\n\
- Do not use the AskUserQuestion tool. If you need a decision, ask in plain text and end your turn.\n\
- When you change rules, skills or knowledge files, finish with a short changelog: file → what changed → why.\n\
- Review notes arrive with timestamps (mm:ss.s) and normalized coordinates (0–1, origin top-left) plus annotated frame \
images. Map each note to the source that produced the video before editing.\n\
- Keep every generated file inside the workspace (for example projects/<project>/), never in hidden temp folders.\n\n\
## Tools on PATH\n{tools}\n{mcp}{extra}\n",
        root = root.display(),
        tools = if tool_lines.is_empty() { "- (none detected)".to_string() } else { tool_lines.join("\n") },
    )
}

async fn spawn(
    app: &AppHandle,
    state: &AppState,
    root: &Path,
    meta: &ThreadMeta,
) -> AppResult<Arc<AgentProc>> {
    let claude = state.require_tool("claude").await?;
    let tools = state.tools().await;
    let settings = state.settings.read().clone();

    let agent_dir = root.join(".clipwright").join("agent");
    std::fs::create_dir_all(&agent_dir)?;
    let settings_file = agent_dir.join("settings.json");
    util::write_json(
        &settings_file,
        &json!({ "permissions": { "allow": allow_rules(&settings.agent, &tools), "deny": DENY } }),
    )?;
    let mcp_file = agent_dir.join("mcp.json");
    util::write_json(&mcp_file, &mcp_config(&settings.agent, &tools, root))?;
    let prompt_file = agent_dir.join(format!("prompt-{}.md", meta.id));
    util::write_atomic(
        &prompt_file,
        system_prompt(root, meta, &settings, &tools).as_bytes(),
    )?;

    let mode = match settings.agent.permission_mode.as_str() {
        "auto" => "auto",
        "full" => "bypassPermissions",
        _ => "acceptEdits",
    };
    let mut cmd = util::command(&claude);
    cmd.args([
        "-p",
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--verbose",
        "--include-partial-messages",
        "--permission-mode",
        mode,
    ])
    .arg("--settings")
    .arg(&settings_file)
    .arg("--mcp-config")
    .arg(&mcp_file)
    .arg("--strict-mcp-config")
    .arg("--append-system-prompt-file")
    .arg(&prompt_file);
    if !settings.agent.model.trim().is_empty() {
        cmd.arg("--model").arg(settings.agent.model.trim());
    }
    if let Some(session) = &meta.session_id {
        cmd.arg("--resume").arg(session);
    }
    cmd.current_dir(root)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env("PATH", tools::agent_path_env(&state.shim_dir()));
    #[cfg(windows)]
    if let Some(bash) = tools
        .iter()
        .find(|t| t.id == "bash")
        .and_then(|t| t.path.clone())
    {
        cmd.env("CLAUDE_CODE_GIT_BASH_PATH", bash);
    }
    #[cfg(unix)]
    cmd.process_group(0);

    let mut child = cmd
        .spawn()
        .map_err(|e| AppError::other(format!("could not start Claude Code: {e}")))?;
    let pid = child.id().unwrap_or(0);
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| AppError::other("no stdout from Claude Code"))?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| AppError::other("no stderr from Claude Code"))?;
    let proc = Arc::new(AgentProc::new(pid, child.stdin.take()));
    state.agents.insert(&meta.id, proc.clone());

    let stderr_tail = Arc::new(Mutex::new(VecDeque::<String>::new()));
    {
        let tail = stderr_tail.clone();
        tauri::async_runtime::spawn(async move {
            let mut lines = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let mut t = tail.lock();
                if t.len() >= 40 {
                    t.pop_front();
                }
                t.push_back(line);
            }
        });
    }

    let app2 = app.clone();
    let root2 = root.to_path_buf();
    let thread_id = meta.id.clone();
    let proc2 = proc.clone();
    tauri::async_runtime::spawn(async move {
        let mut lines = BufReader::new(stdout).lines();
        loop {
            match lines.next_line().await {
                Ok(Some(line)) => handle_line(&app2, &root2, &thread_id, &proc2, &line),
                Ok(None) => break,
                Err(e) => {
                    log::warn!("agent stdout error: {e}");
                    break;
                }
            }
        }
        let code = child.wait().await.ok().and_then(|s| s.code());
        let state = app2.state::<AppState>();
        state.agents.remove_if_same(&thread_id, pid);
        let was_busy = proc2.busy.swap(false, Ordering::SeqCst);
        let stderr: Vec<String> = stderr_tail.lock().iter().cloned().collect();
        let event = json!({
            "type": "clipwright_exit",
            "code": code,
            "wasBusy": was_busy,
            "stderr": stderr.join("\n"),
            "at": util::now_iso(),
        });
        if was_busy {
            append_event(&root2, &thread_id, &event);
            update_meta(&root2, &thread_id, |m| {
                m.last_error = Some(format!("Claude Code exited (code {code:?})"));
            });
        }
        emit(&app2, &thread_id, event);
    });

    Ok(proc)
}

/// Cost of the turn a `result` event closes. Claude Code reports `total_cost_usd` cumulatively
/// for the whole process, so prefer its per-turn breakdown and otherwise take the difference
/// from the previous result of the same process.
fn turn_cost(event: &Value, previous_total: f64) -> f64 {
    if let Some(since) = event
        .get("model_usage_since_last_result")
        .and_then(Value::as_object)
    {
        return since
            .values()
            .filter_map(|m| m.get("costUSD").and_then(Value::as_f64))
            .sum();
    }
    let total = event
        .get("total_cost_usd")
        .and_then(Value::as_f64)
        .unwrap_or(0.0);
    (total - previous_total).max(0.0)
}

/// Bookkeeping for a turn's `result`: returns its own cost and the error to record, and marks
/// the event for the UI (`clipwright_cost_usd`, and `clipwright_interrupted` when Stop ended it).
fn settle_result(proc: &AgentProc, event: &mut Value) -> (f64, Option<String>) {
    let total = event
        .get("total_cost_usd")
        .and_then(Value::as_f64)
        .unwrap_or(0.0);
    let cost = {
        let mut last = proc.last_total_cost.lock();
        let cost = turn_cost(event, *last);
        *last = total;
        cost
    };
    let is_error = event
        .get("is_error")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    // A turn ended by Stop reports an error; it is the user's choice, not a failure.
    let interrupted = proc.interrupting.swap(false, Ordering::SeqCst) && is_error;
    if let Some(obj) = event.as_object_mut() {
        // The UI shows this per-turn figure instead of the cumulative total.
        obj.insert("clipwright_cost_usd".into(), json!(cost));
        if interrupted {
            obj.insert("clipwright_interrupted".into(), json!(true));
        }
    }
    let error = (is_error && !interrupted).then(|| {
        event
            .get("result")
            .and_then(Value::as_str)
            .or_else(|| event.get("subtype").and_then(Value::as_str))
            .unwrap_or("error")
            .to_string()
    });
    (cost, error)
}

/// True for events Claude Code only sends while it works on a turn. Every turn opens with
/// `system/init`, including one it starts by itself after a background task finishes; model
/// output (`stream_event`, `assistant`) and tool results (`user`) follow. Bookkeeping such as
/// `system/task_summary` (sent after every `result`), `task_updated`, `task_notification`,
/// `background_tasks_changed`, `rate_limit_event` or a `control_response` also arrives between
/// turns, so it must not mark the thread as running.
fn is_turn_activity(event: &Value) -> bool {
    match event.get("type").and_then(Value::as_str) {
        Some("stream_event" | "assistant" | "user") => true,
        Some("system") => event.get("subtype").and_then(Value::as_str) == Some("init"),
        _ => false,
    }
}

fn handle_line(app: &AppHandle, root: &Path, thread_id: &str, proc: &AgentProc, line: &str) {
    for event in process_line(root, thread_id, proc, line) {
        emit(app, thread_id, event);
    }
}

/// Handles one stdout line of Claude Code: thread bookkeeping and storage. Returns the events
/// for the UI, in order.
fn process_line(root: &Path, thread_id: &str, proc: &AgentProc, line: &str) -> Vec<Value> {
    let line = line.trim();
    if line.is_empty() {
        return Vec::new();
    }
    let Ok(mut event) = serde_json::from_str::<Value>(line) else {
        return vec![
            json!({ "type": "clipwright_raw", "line": line.chars().take(2000).collect::<String>() }),
        ];
    };
    let mut out = Vec::with_capacity(2);
    // A turn Claude Code started by itself gets the same running state as one the user sent:
    // running indicator, Stop, and a place in the status bar.
    if is_turn_activity(&event) && proc.begin_turn() {
        out.push(status_event(true));
    }
    let kind = event
        .get("type")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    match kind.as_str() {
        "system" if event.get("subtype").and_then(Value::as_str) == Some("init") => {
            let session = event
                .get("session_id")
                .and_then(Value::as_str)
                .map(str::to_string);
            let model = event
                .get("model")
                .and_then(Value::as_str)
                .map(str::to_string);
            update_meta(root, thread_id, |m| {
                if session.is_some() {
                    m.session_id = session;
                }
                m.model = model;
            });
        }
        "result" => {
            let (cost, error) = settle_result(proc, &mut event);
            update_meta(root, thread_id, |m| {
                m.turns += 1;
                m.total_cost_usd += cost;
                m.last_error = error;
                m.updated_at = util::now_iso();
            });
            // Cleared last: `agent_stop` waits for it, after the interrupt flag was read.
            proc.busy.store(false, Ordering::SeqCst);
        }
        _ => {}
    }
    let compacted = compact(&event);
    if kind != "stream_event" {
        append_event(root, thread_id, &compacted);
    }
    out.push(compacted);
    out
}

// ---------------------------------------------------------------- commands

#[tauri::command]
pub fn agent_threads(
    state: State<'_, AppState>,
    subject: Option<String>,
) -> AppResult<Vec<ThreadMeta>> {
    let root = state.root()?;
    let mut out: Vec<ThreadMeta> = Vec::new();
    let Ok(entries) = std::fs::read_dir(threads_dir(&root)) else {
        return Ok(out);
    };
    for e in entries.flatten() {
        let path = e.path();
        if util::ext_of(&path) != "json" {
            continue;
        }
        if let Ok(meta) = util::read_json::<ThreadMeta>(&path) {
            if subject.as_ref().is_none_or(|s| s == &meta.subject) {
                out.push(meta);
            }
        }
    }
    out.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    Ok(out)
}

#[tauri::command]
pub fn agent_thread_create(
    state: State<'_, AppState>,
    subject: String,
    title: Option<String>,
) -> AppResult<ThreadMeta> {
    let root = state.root()?;
    if !subject.is_empty() {
        util::normalize_rel(&subject)?;
    }
    std::fs::create_dir_all(threads_dir(&root))?;
    let now = util::now_iso();
    let meta = ThreadMeta {
        id: uuid::Uuid::new_v4().to_string(),
        subject,
        title: title.unwrap_or_default(),
        created_at: now.clone(),
        updated_at: now,
        ..Default::default()
    };
    save_meta(&root, &meta)?;
    Ok(meta)
}

#[tauri::command]
pub fn agent_thread_rename(
    state: State<'_, AppState>,
    thread_id: String,
    title: String,
) -> AppResult<ThreadMeta> {
    let root = state.root()?;
    let mut meta = load_meta(&root, &thread_id)?;
    meta.title = title.trim().to_string();
    save_meta(&root, &meta)?;
    Ok(meta)
}

#[tauri::command]
pub fn agent_thread_delete(state: State<'_, AppState>, thread_id: String) -> AppResult<()> {
    let root = state.root()?;
    check_id(&thread_id)?;
    state.agents.kill(&thread_id);
    for path in [
        meta_path(&root, &thread_id),
        events_path(&root, &thread_id),
        threads_dir(&root).join(&thread_id),
    ] {
        if path.exists() {
            trash::delete(&path)?;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn agent_thread_events(state: State<'_, AppState>, thread_id: String) -> AppResult<Vec<Value>> {
    let root = state.root()?;
    check_id(&thread_id)?;
    let Ok(text) = std::fs::read_to_string(events_path(&root, &thread_id)) else {
        return Ok(Vec::new());
    };
    Ok(text
        .lines()
        .filter_map(|l| serde_json::from_str(l).ok())
        .collect())
}

#[tauri::command]
pub async fn agent_send(
    app: AppHandle,
    state: State<'_, AppState>,
    thread_id: String,
    text: String,
    images: Vec<ImageInput>,
) -> AppResult<()> {
    let root = state.root()?;
    let mut meta = load_meta(&root, &thread_id)?;
    if text.trim().is_empty() && images.is_empty() {
        return Err(AppError::Invalid("empty message".into()));
    }

    // Keep attachments on disk so the transcript can show them later.
    let att_dir = threads_dir(&root).join(&thread_id);
    let mut saved = Vec::new();
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S").to_string();
    for (i, img) in images.iter().enumerate() {
        let ext = match img.media_type.as_str() {
            "image/jpeg" => "jpg",
            "image/png" => "png",
            "image/webp" => "webp",
            "image/gif" => "gif",
            other => return Err(AppError::Invalid(format!("unsupported image type {other}"))),
        };
        let bytes = base64::engine::general_purpose::STANDARD.decode(img.data.trim())?;
        std::fs::create_dir_all(&att_dir)?;
        let path = att_dir.join(format!("{stamp}-{}.{ext}", i + 1));
        std::fs::write(&path, bytes)?;
        saved.push(util::to_rel(&root, &path).unwrap_or_default());
    }

    if meta.title.trim().is_empty() {
        let first = text
            .lines()
            .map(str::trim)
            .find(|l| !l.is_empty())
            .unwrap_or("Ảnh đính kèm");
        meta.title = first.chars().take(64).collect();
    }
    meta.updated_at = util::now_iso();
    save_meta(&root, &meta)?;

    let user_event =
        json!({ "type": "clipwright_user", "text": text, "images": saved, "at": util::now_iso() });
    append_event(&root, &thread_id, &user_event);
    emit(&app, &thread_id, user_event);

    let proc = match state.agents.get(&thread_id) {
        Some(p) => p,
        None => match spawn(&app, &state, &root, &meta).await {
            Ok(p) => p,
            Err(e) => {
                let ev = json!({ "type": "clipwright_error", "message": e.to_string(), "at": util::now_iso() });
                append_event(&root, &thread_id, &ev);
                emit(&app, &thread_id, ev);
                return Err(e);
            }
        },
    };

    let mut content: Vec<Value> = images
        .iter()
        .map(|img| json!({ "type": "image", "source": { "type": "base64", "media_type": img.media_type, "data": img.data } }))
        .collect();
    if !text.trim().is_empty() {
        content.push(json!({ "type": "text", "text": text }));
    }
    let message = json!({ "type": "user", "message": { "role": "user", "content": content }, "parent_tool_use_id": null });

    proc.busy.store(true, Ordering::SeqCst);
    emit(&app, &thread_id, status_event(true));
    if let Err(e) = write_line(&proc, &message).await {
        proc.busy.store(false, Ordering::SeqCst);
        state.agents.kill(&thread_id);
        return Err(AppError::other(format!(
            "could not send to Claude Code: {e}"
        )));
    }
    Ok(())
}

/// Writes one stream-json message to the agent's stdin.
async fn write_line(proc: &AgentProc, value: &Value) -> std::io::Result<()> {
    let line = format!("{value}\n");
    let mut guard = proc.stdin.lock().await;
    let stdin = guard
        .as_mut()
        .ok_or_else(|| std::io::Error::other("agent stdin closed"))?;
    stdin.write_all(line.as_bytes()).await?;
    stdin.flush().await
}

/// Waits until the current turn has ended (its `result` arrived or the process exited).
async fn wait_idle(proc: &AgentProc, limit: Duration) -> bool {
    let deadline = tokio::time::Instant::now() + limit;
    while proc.busy.load(Ordering::SeqCst) {
        if tokio::time::Instant::now() >= deadline {
            return false;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    true
}

/// Stops the running turn. Claude Code's interrupt request ends it gracefully: the partial
/// reply stays in the session and the process stays ready for the next message. Only when the
/// process does not answer within `STOP_GRACE` is it killed (the next message then resumes).
#[tauri::command]
pub async fn agent_stop(
    app: AppHandle,
    state: State<'_, AppState>,
    thread_id: String,
) -> AppResult<()> {
    let root = state.root()?;
    check_id(&thread_id)?;
    let Some(proc) = state.agents.get(&thread_id) else {
        return Ok(());
    };
    if !proc.busy.load(Ordering::SeqCst) {
        // Nothing is running; just let the UI leave its running state.
        emit(&app, &thread_id, status_event(false));
        return Ok(());
    }
    proc.interrupting.store(true, Ordering::SeqCst);
    let request = json!({
        "type": "control_request",
        "request_id": uuid::Uuid::new_v4().to_string(),
        "request": { "subtype": "interrupt" },
    });
    let ended = write_line(&proc, &request).await.is_ok() && wait_idle(&proc, STOP_GRACE).await;
    proc.interrupting.store(false, Ordering::SeqCst);
    if ended {
        // The turn's `result` (marked `clipwright_interrupted`) already told the UI.
        return Ok(());
    }
    // Marked killed before busy is cleared, so output still in the pipe cannot restart the
    // running state (see `AgentProc::begin_turn`).
    proc.killed.store(true, Ordering::SeqCst);
    proc.busy.store(false, Ordering::SeqCst);
    state.agents.kill(&thread_id);
    let event = json!({ "type": "clipwright_interrupted", "at": util::now_iso() });
    append_event(&root, &thread_id, &event);
    emit(&app, &thread_id, event);
    Ok(())
}

#[tauri::command]
pub fn agent_status(state: State<'_, AppState>) -> Vec<AgentStatus> {
    state.agents.status()
}

/// Permission rules the agent runs with (built-in allowlist, detected ArtCraft CLIs and MCP
/// servers, the user's extra rules), so the UI never offers to allow what is already allowed.
#[tauri::command]
pub async fn agent_allowed_rules(state: State<'_, AppState>) -> AppResult<Vec<String>> {
    let tools = state.tools().await;
    let agent = state.settings.read().agent.clone();
    Ok(allow_rules(&agent, &tools))
}

/// Adds a permission rule (e.g. after a denial) and restarts agent processes so the next
/// message picks it up.
#[tauri::command]
pub fn agent_allow_rule(state: State<'_, AppState>, rule: String) -> AppResult<Settings> {
    let rule = rule.trim().to_string();
    if rule.is_empty() {
        return Err(AppError::Invalid("empty rule".into()));
    }
    {
        let mut settings = state.settings.write();
        if !settings.agent.extra_allow.contains(&rule) {
            settings.agent.extra_allow.push(rule);
        }
    }
    state.save_settings()?;
    state.agents.kill_all();
    Ok(state.settings.read().clone())
}

/// Restarts idle agent processes so new settings apply on the next message.
#[tauri::command]
pub fn agent_restart(state: State<'_, AppState>) {
    state.agents.kill_all();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compact_truncates_and_drops_duplicates() {
        let big = "x".repeat(MAX_STORED_STRING + 50);
        let v = json!({ "a": big, "tool_use_result": { "big": true }, "list": [1, "ok"] });
        let c = compact(&v);
        assert!(c.get("tool_use_result").is_none());
        assert!(c["a"].as_str().unwrap().ends_with("[50 more characters]"));
        assert_eq!(c["list"][1], "ok");
    }

    #[test]
    fn rules_include_extras_without_duplicates() {
        let agent = AgentSettings {
            extra_allow: vec!["Bash(magick *)".into(), "Read".into()],
            craft_mcp: vec!["effectcraft".into()],
            ..Default::default()
        };
        let rules = allow_rules(&agent, &[]);
        assert!(rules.contains(&"Bash(magick *)".to_string()));
        assert!(rules.contains(&"mcp__effectcraft".to_string()));
        assert_eq!(rules.iter().filter(|r| r.as_str() == "Read").count(), 1);
    }

    #[test]
    fn every_craft_mcp_server_runs_headless_in_the_workspace() {
        let ids = [
            "effectcraft",
            "soundcraft",
            "photocraft",
            "vectorcraft",
            "texturecraft",
            "materialcraft",
        ];
        let tools: Vec<ToolInfo> = ids
            .iter()
            .map(|id| ToolInfo {
                id: id.to_string(),
                name: id.to_string(),
                group: "craft".into(),
                bin: format!("{id}-cli"),
                path: Some(format!("/opt/artcraft/{id}-cli")),
                version: None,
                source: Some("known".into()),
                required: false,
                login: None,
            })
            .collect();
        let agent = AgentSettings {
            craft_mcp: ids.iter().map(|id| id.to_string()).collect(),
            ..Default::default()
        };
        let config = mcp_config(&agent, &tools, Path::new("/w"));
        let servers = config["mcpServers"].as_object().unwrap();
        assert_eq!(servers.len(), ids.len());
        for (id, server) in servers {
            let args: Vec<&str> = server["args"]
                .as_array()
                .unwrap()
                .iter()
                .filter_map(Value::as_str)
                .collect();
            assert_eq!(args.first(), Some(&"mcp"), "{id}");
            // PhotoCraft rejected `--headless` ("unexpected argument") and never connected.
            assert!(!args.contains(&"--headless"), "{id}: {args:?}");
            assert_eq!(
                args.iter().filter(|a| **a == "/w").count(),
                2,
                "{id}: {args:?}"
            );
        }
        assert_eq!(
            servers["photocraft"]["args"],
            json!([
                "mcp",
                "--automation-read-root",
                "/w",
                "--automation-write-root",
                "/w"
            ])
        );
    }

    #[test]
    fn turn_cost_is_per_turn_not_cumulative() {
        // Second result of one process: totals are cumulative, the breakdown is per turn.
        let second = json!({
            "total_cost_usd": 0.96,
            "model_usage_since_last_result": { "opus": { "costUSD": 0.15 }, "haiku": { "costUSD": 0.05 } }
        });
        assert!((turn_cost(&second, 0.75) - 0.2).abs() < 1e-9);
        let older_cli = json!({ "total_cost_usd": 0.96 });
        assert!((turn_cost(&older_cli, 0.75) - 0.21).abs() < 1e-9);
        assert!((turn_cost(&older_cli, 0.0) - 0.96).abs() < 1e-9);
        assert_eq!(
            turn_cost(&json!({ "model_usage_since_last_result": {} }), 0.5),
            0.0
        );
    }

    fn idle_proc() -> AgentProc {
        AgentProc::new(0, None)
    }

    /// `type/subtype` (or `type/state`) of each event, for compact assertions.
    fn kinds(events: &[Value]) -> Vec<String> {
        events
            .iter()
            .map(|e| {
                let kind = e["type"].as_str().unwrap_or("?");
                match e
                    .get("subtype")
                    .or_else(|| e.get("state"))
                    .and_then(Value::as_str)
                {
                    Some(sub) => format!("{kind}/{sub}"),
                    None => kind.to_string(),
                }
            })
            .collect()
    }

    #[test]
    fn a_turn_claude_code_starts_by_itself_is_running() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::create_dir_all(threads_dir(root)).unwrap();
        let proc = idle_proc();
        let feed = |event: Value| kinds(&process_line(root, "t", &proc, &event.to_string()));

        // The user's turn ends; Claude Code 2.1 keeps reporting background tasks while idle.
        proc.busy.store(true, Ordering::SeqCst);
        assert_eq!(
            feed(json!({ "type": "result", "subtype": "success", "is_error": false })),
            ["result/success"]
        );
        for idle in [
            json!({ "type": "system", "subtype": "task_summary", "detail": null }),
            json!({ "type": "system", "subtype": "task_updated", "task_id": "b1", "patch": { "status": "completed" } }),
            json!({ "type": "system", "subtype": "task_notification", "task_id": "b1", "status": "completed", "summary": "Background command finished" }),
            json!({ "type": "system", "subtype": "background_tasks_changed", "tasks": [] }),
            json!({ "type": "rate_limit_event", "rate_limit_info": {} }),
            json!({ "type": "control_response", "response": { "subtype": "success" } }),
        ] {
            assert_eq!(feed(idle.clone()).len(), 1, "{idle}");
            assert!(!proc.busy.load(Ordering::SeqCst), "{idle}");
        }

        // The finished render wakes Claude Code up and it starts a turn without a user message.
        assert_eq!(
            feed(json!({ "type": "system", "subtype": "init", "session_id": "s" })),
            ["clipwright_status/running", "system/init"]
        );
        assert!(proc.busy.load(Ordering::SeqCst));
        assert_eq!(
            feed(json!({ "type": "stream_event", "event": { "type": "message_start" } })),
            ["stream_event"]
        );
        assert_eq!(
            feed(json!({ "type": "assistant", "message": { "id": "m", "content": [] } })),
            ["assistant"]
        );
        assert_eq!(
            feed(json!({ "type": "result", "subtype": "success", "is_error": false })),
            ["result/success"]
        );
        assert!(!proc.busy.load(Ordering::SeqCst));
        assert_eq!(
            feed(json!({ "type": "system", "subtype": "task_summary", "detail": null })),
            ["system/task_summary"]
        );
        assert!(!proc.busy.load(Ordering::SeqCst));

        // The status event is for the UI only, like the one `agent_send` emits.
        let stored = std::fs::read_to_string(events_path(root, "t")).unwrap();
        assert!(!stored.contains("clipwright_status"));
        assert!(!stored.contains("stream_event"));
        assert_eq!(stored.lines().count(), 11);
    }

    #[test]
    fn model_output_while_idle_also_starts_a_turn() {
        let dir = tempfile::tempdir().unwrap();
        let proc = idle_proc();
        let line = json!({ "type": "stream_event", "event": { "type": "message_start" } });
        let out = process_line(dir.path(), "t", &proc, &line.to_string());
        assert_eq!(kinds(&out), ["clipwright_status/running", "stream_event"]);
        assert!(proc.busy.load(Ordering::SeqCst));
    }

    #[test]
    fn a_killed_process_does_not_start_a_turn() {
        let dir = tempfile::tempdir().unwrap();
        let proc = idle_proc();
        proc.killed.store(true, Ordering::SeqCst);
        let line = json!({ "type": "assistant", "message": { "content": [] } });
        let out = process_line(dir.path(), "t", &proc, &line.to_string());
        assert_eq!(kinds(&out), ["assistant"]);
        assert!(!proc.busy.load(Ordering::SeqCst));
        let raw = process_line(dir.path(), "t", &proc, "Loading MCP servers…");
        assert_eq!(kinds(&raw), ["clipwright_raw"]);
        assert!(process_line(dir.path(), "t", &proc, "   ").is_empty());
    }

    #[test]
    fn a_stopped_turn_is_not_an_error() {
        let proc = idle_proc();
        proc.interrupting.store(true, Ordering::SeqCst);
        let mut stopped = json!({ "type": "result", "subtype": "error_during_execution", "is_error": true, "result": "", "total_cost_usd": 0.01 });
        let (cost, error) = settle_result(&proc, &mut stopped);
        assert_eq!(error, None);
        assert_eq!(stopped["clipwright_interrupted"], true);
        assert!((cost - 0.01).abs() < 1e-9);
        assert!(!proc.interrupting.load(Ordering::SeqCst));
        // A real failure in a later turn is still recorded as one.
        let mut failed = json!({ "type": "result", "is_error": true, "result": "API Error: overloaded", "total_cost_usd": 0.03 });
        let (cost, error) = settle_result(&proc, &mut failed);
        assert_eq!(error.as_deref(), Some("API Error: overloaded"));
        assert!(failed.get("clipwright_interrupted").is_none());
        assert!((cost - 0.02).abs() < 1e-9);
    }

    #[tokio::test]
    async fn stop_waits_for_the_turn_to_end() {
        let proc = Arc::new(idle_proc());
        proc.busy.store(true, Ordering::SeqCst);
        let p = proc.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(100)).await;
            p.busy.store(false, Ordering::SeqCst);
        });
        assert!(wait_idle(&proc, Duration::from_secs(2)).await);
        proc.busy.store(true, Ordering::SeqCst);
        assert!(!wait_idle(&proc, Duration::from_millis(150)).await);
        assert!(write_line(&proc, &json!({})).await.is_err(), "no stdin");
    }

    #[test]
    fn thread_ids_are_validated() {
        assert!(check_id("0b9c-AA").is_ok());
        assert!(check_id("../x").is_err());
        assert!(check_id("").is_err());
    }
}
