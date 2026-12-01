//! Detection of the external programs Clipwright orchestrates (Claude Code, FFmpeg,
//! yt-dlp, ArtCraft CLIs…) and the PATH/shims handed to the agent.

use std::collections::BTreeMap;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use chrono::{DateTime, Utc};
use serde::Serialize;
use serde_json::Value;
use tauri::State;

use crate::error::AppResult;
use crate::state::AppState;
use crate::util;

/// How long a sign-in check may run before its answer counts as unknown.
const LOGIN_TIMEOUT: Duration = Duration::from_secs(10);

pub struct ToolSpec {
    pub id: &'static str,
    pub name: &'static str,
    /// "agent" | "media" | "system" | "craft"
    pub group: &'static str,
    pub bins: &'static [&'static str],
    pub version_args: &'static [&'static str],
    /// The CLI's own sign-in check, for tools that need an account (empty: none).
    pub login_args: &'static [&'static str],
    pub required: bool,
    /// Registry key under `SOFTWARE\` holding `InstallDir` (ArtCraft apps on Windows).
    pub registry_app: Option<&'static str>,
}

macro_rules! craft {
    ($id:literal, $name:literal, $bin:literal) => {
        ToolSpec {
            id: $id,
            name: $name,
            group: "craft",
            bins: &[$bin],
            version_args: &["--version"],
            login_args: &[],
            required: false,
            registry_app: Some($name),
        }
    };
}

pub const SPECS: &[ToolSpec] = &[
    ToolSpec {
        id: "claude",
        name: "Claude Code",
        group: "agent",
        bins: &["claude"],
        version_args: &["--version"],
        login_args: &["auth", "status", "--json"],
        required: true,
        registry_app: None,
    },
    ToolSpec {
        id: "codex",
        name: "Codex CLI",
        group: "agent",
        bins: &["codex"],
        version_args: &["--version"],
        login_args: &["login", "status"],
        required: false,
        registry_app: None,
    },
    ToolSpec {
        id: "gemini",
        name: "Gemini CLI",
        group: "agent",
        bins: &["gemini"],
        version_args: &["--version"],
        login_args: &[],
        required: false,
        registry_app: None,
    },
    ToolSpec {
        id: "ffmpeg",
        name: "FFmpeg",
        group: "media",
        bins: &["ffmpeg"],
        version_args: &["-version"],
        login_args: &[],
        required: true,
        registry_app: None,
    },
    ToolSpec {
        id: "ffprobe",
        name: "FFprobe",
        group: "media",
        bins: &["ffprobe"],
        version_args: &["-version"],
        login_args: &[],
        required: true,
        registry_app: None,
    },
    ToolSpec {
        id: "ytdlp",
        name: "yt-dlp",
        group: "media",
        bins: &["yt-dlp"],
        version_args: &["--version"],
        login_args: &[],
        required: false,
        registry_app: None,
    },
    ToolSpec {
        id: "whisper",
        name: "whisper.cpp",
        group: "media",
        bins: &["whisper-cli", "whisper-cpp"],
        version_args: &[],
        login_args: &[],
        required: false,
        registry_app: None,
    },
    ToolSpec {
        id: "node",
        name: "Node.js",
        group: "system",
        bins: &["node"],
        version_args: &["--version"],
        login_args: &[],
        required: false,
        registry_app: None,
    },
    ToolSpec {
        id: "git",
        name: "Git",
        group: "system",
        bins: &["git"],
        version_args: &["--version"],
        login_args: &[],
        required: false,
        registry_app: None,
    },
    ToolSpec {
        id: "bash",
        name: "Bash",
        group: "system",
        bins: &["bash"],
        version_args: &["--version"],
        login_args: &[],
        required: false,
        registry_app: None,
    },
    craft!("effectcraft", "EffectCraft", "effectcraft-cli"),
    craft!("filmcraft", "FilmCraft", "filmcraft-cli"),
    craft!("soundcraft", "SoundCraft", "soundcraft-cli"),
    craft!("photocraft", "PhotoCraft", "photocraft-cli"),
    craft!("vectorcraft", "VectorCraft", "vectorcraft-cli"),
    craft!("anicraft", "AniCraft", "anicraft-cli"),
    craft!("texturecraft", "TextureCraft", "texturecraft-cli"),
    craft!("materialcraft", "MaterialCraft", "materialcraft-cli"),
];

/// Whether an agent CLI is signed in, as its own status command reports it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Login {
    LoggedIn,
    /// Signed out, or the saved login has expired.
    LoggedOut,
    /// The check failed, timed out or printed something unexpected.
    Unknown,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolInfo {
    pub id: String,
    pub name: String,
    pub group: String,
    pub bin: String,
    pub path: Option<String>,
    pub version: Option<String>,
    /// "override" | "path" | "known" | "registry"
    pub source: Option<String>,
    pub required: bool,
    /// Sign-in state of tools that need an account (Claude Code, Codex) once they are found.
    pub login: Option<Login>,
}

pub async fn detect_all(overrides: &BTreeMap<String, String>) -> Vec<ToolInfo> {
    let mut handles = Vec::new();
    for spec in SPECS {
        let ov = overrides.get(spec.id).cloned();
        handles.push(tokio::spawn(async move { detect_one(spec, ov).await }));
    }
    let mut out = Vec::with_capacity(handles.len());
    for h in handles {
        if let Ok(info) = h.await {
            out.push(info);
        }
    }
    out
}

async fn detect_one(spec: &'static ToolSpec, ov: Option<String>) -> ToolInfo {
    let (path, source) = tokio::task::spawn_blocking(move || locate(spec, ov.as_deref()))
        .await
        .unwrap_or((None, None));
    let (version, login) = match &path {
        Some(p) => tokio::join!(
            async {
                if spec.version_args.is_empty() {
                    None
                } else {
                    version_of(spec.id, p, spec.version_args).await
                }
            },
            async {
                if spec.login_args.is_empty() {
                    None
                } else {
                    Some(login_of(spec.id, p, spec.login_args).await)
                }
            },
        ),
        None => (None, None),
    };
    ToolInfo {
        id: spec.id.into(),
        name: spec.name.into(),
        group: spec.group.into(),
        bin: spec.bins.first().copied().unwrap_or(spec.id).into(),
        path: path.map(|p| p.to_string_lossy().into_owned()),
        version,
        source: source.map(Into::into),
        required: spec.required,
        login,
    }
}

fn locate(spec: &ToolSpec, ov: Option<&str>) -> (Option<PathBuf>, Option<&'static str>) {
    if let Some(o) = ov.map(str::trim).filter(|o| !o.is_empty()) {
        let p = PathBuf::from(o);
        if p.is_file() {
            return (Some(p), Some("override"));
        }
    }
    if spec.id == "bash" && cfg!(windows) {
        // The WSL launcher (C:\Windows\System32\bash.exe) is not what Claude Code needs.
        if let Some(p) = known_locations(spec).into_iter().find(|p| p.is_file()) {
            return (Some(p), Some("known"));
        }
    }
    for bin in spec.bins {
        if let Some(p) = which_executable(bin) {
            return (Some(p), Some("path"));
        }
    }
    if let Some(app) = spec.registry_app {
        if let Some(p) = registry_tool(app, spec.bins[0]) {
            return (Some(p), Some("registry"));
        }
    }
    for p in known_locations(spec) {
        if p.is_file() {
            return (Some(p), Some("known"));
        }
    }
    (None, None)
}

fn which_executable(bin: &str) -> Option<PathBuf> {
    let all = which::which_all(bin).ok()?;
    all.into_iter().find(|p| {
        if cfg!(windows) {
            matches!(util::ext_of(p).as_str(), "exe" | "cmd" | "bat" | "com")
        } else {
            true
        }
    })
}

#[cfg(windows)]
fn registry_tool(app: &str, bin: &str) -> Option<PathBuf> {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    use winreg::RegKey;
    for hive in [HKEY_LOCAL_MACHINE, HKEY_CURRENT_USER] {
        let root = RegKey::predef(hive);
        if let Ok(key) = root.open_subkey(format!("SOFTWARE\\{app}")) {
            if let Ok(dir) = key.get_value::<String, _>("InstallDir") {
                let p = PathBuf::from(dir).join(format!("{bin}.exe"));
                if p.is_file() {
                    return Some(p);
                }
            }
        }
        let app_paths = format!(
            "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\{}.exe",
            app.to_ascii_lowercase()
        );
        if let Ok(key) = root.open_subkey(app_paths) {
            if let Ok(exe) = key.get_value::<String, _>("") {
                let exe = PathBuf::from(exe.trim_matches('"'));
                if let Some(dir) = exe.parent() {
                    let p = dir.join(format!("{bin}.exe"));
                    if p.is_file() {
                        return Some(p);
                    }
                }
            }
        }
    }
    None
}

#[cfg(not(windows))]
fn registry_tool(_app: &str, _bin: &str) -> Option<PathBuf> {
    None
}

/// Finds `<root>/<prefix>*/…/<file>` up to two levels deep (WinGet package folders).
#[cfg(windows)]
fn find_under(root: &Path, prefix: &str, file: &str) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let Ok(entries) = std::fs::read_dir(root) else {
        return out;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !name.starts_with(prefix) {
            continue;
        }
        let dir = entry.path();
        out.push(dir.join(file));
        out.push(dir.join("bin").join(file));
        if let Ok(children) = std::fs::read_dir(&dir) {
            for child in children.flatten() {
                out.push(child.path().join("bin").join(file));
                out.push(child.path().join(file));
            }
        }
    }
    out
}

#[cfg(windows)]
fn known_locations(spec: &ToolSpec) -> Vec<PathBuf> {
    let home = dirs::home_dir().unwrap_or_default();
    let local = dirs::data_local_dir().unwrap_or_default();
    let roaming = dirs::data_dir().unwrap_or_default();
    let pf = std::env::var_os("ProgramFiles")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("C:\\Program Files"));
    let winget = local.join("Microsoft").join("WinGet");
    let npm = roaming.join("npm");
    let bin = spec.bins.first().copied().unwrap_or(spec.id);
    let exe = format!("{bin}.exe");
    match spec.id {
        "claude" => vec![
            home.join(".local").join("bin").join("claude.exe"),
            npm.join("claude.cmd"),
        ],
        "codex" | "gemini" => vec![npm.join(format!("{bin}.cmd"))],
        "ffmpeg" | "ffprobe" => {
            let mut v = vec![winget.join("Links").join(&exe)];
            v.extend(find_under(&winget.join("Packages"), "Gyan.FFmpeg", &exe));
            v.extend(find_under(&winget.join("Packages"), "BtbN.FFmpeg", &exe));
            v.push(pf.join("ffmpeg").join("bin").join(&exe));
            v.push(PathBuf::from("C:\\ffmpeg\\bin").join(&exe));
            v.push(home.join("scoop").join("shims").join(&exe));
            v.push(PathBuf::from("C:\\ProgramData\\chocolatey\\bin").join(&exe));
            v
        }
        "ytdlp" => {
            let mut v = vec![winget.join("Links").join("yt-dlp.exe")];
            v.extend(find_under(
                &winget.join("Packages"),
                "yt-dlp.yt-dlp",
                "yt-dlp.exe",
            ));
            v.push(home.join("scoop").join("shims").join("yt-dlp.exe"));
            v
        }
        "whisper" => vec![
            local
                .join("Programs")
                .join("whisper.cpp")
                .join("whisper-cli.exe"),
            home.join("whisper.cpp").join("whisper-cli.exe"),
        ],
        "node" => vec![pf.join("nodejs").join("node.exe")],
        "git" => vec![pf.join("Git").join("cmd").join("git.exe")],
        "bash" => vec![
            pf.join("Git").join("bin").join("bash.exe"),
            local
                .join("Programs")
                .join("Git")
                .join("bin")
                .join("bash.exe"),
        ],
        _ => vec![],
    }
}

#[cfg(not(windows))]
fn known_locations(spec: &ToolSpec) -> Vec<PathBuf> {
    let home = dirs::home_dir().unwrap_or_default();
    let mut v = Vec::new();
    for bin in spec.bins {
        v.push(home.join(".local").join("bin").join(bin));
        v.push(PathBuf::from("/usr/local/bin").join(bin));
        v.push(PathBuf::from("/usr/bin").join(bin));
        v.push(PathBuf::from("/opt/artcraft").join(bin));
    }
    v
}

async fn version_of(id: &str, path: &Path, args: &[&str]) -> Option<String> {
    let mut cmd = util::command(path);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let out = tokio::time::timeout(Duration::from_secs(12), cmd.output())
        .await
        .ok()?
        .ok()?;
    let mut text = String::from_utf8_lossy(&out.stdout).into_owned();
    text.push('\n');
    text.push_str(&String::from_utf8_lossy(&out.stderr));
    let line = text.lines().map(str::trim).find(|l| !l.is_empty())?;
    let line = match id {
        "ffmpeg" | "ffprobe" => line.split(" Copyright").next().unwrap_or(line),
        _ => line,
    };
    Some(line.chars().take(96).collect())
}

/// Runs the CLI's own sign-in check (`claude auth status --json`, `codex login status`) on the
/// async runtime with a timeout. These commands print no tokens; their output can still name
/// the account, so it is only parsed here, never logged or stored.
async fn login_of(id: &str, path: &Path, args: &[&str]) -> Login {
    let mut cmd = util::command(path);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let Ok(Ok(out)) = tokio::time::timeout(LOGIN_TIMEOUT, cmd.output()).await else {
        return Login::Unknown;
    };
    match id {
        "claude" => claude_login(&out.stdout, Utc::now()),
        "codex" => {
            let mut text = String::from_utf8_lossy(&out.stdout).into_owned();
            text.push('\n');
            text.push_str(&String::from_utf8_lossy(&out.stderr));
            codex_login(out.status.code(), &text)
        }
        _ => Login::Unknown,
    }
}

/// Reads `claude auth status --json` (Claude Code 2.1): `{"loggedIn": bool,
/// "loginExpiresAt": "<RFC 3339>" | null, …}`. A login past `loginExpiresAt` needs `/login`
/// again, even though the credentials are still on disk.
fn claude_login(stdout: &[u8], now: DateTime<Utc>) -> Login {
    let Ok(status) = serde_json::from_slice::<Value>(stdout) else {
        return Login::Unknown;
    };
    match status.get("loggedIn").and_then(Value::as_bool) {
        Some(true) => {
            let expired = status
                .get("loginExpiresAt")
                .and_then(Value::as_str)
                .and_then(|t| DateTime::parse_from_rfc3339(t).ok())
                .is_some_and(|t| t.with_timezone(&Utc) <= now);
            if expired {
                Login::LoggedOut
            } else {
                Login::LoggedIn
            }
        }
        Some(false) => Login::LoggedOut,
        None => Login::Unknown,
    }
}

/// Reads `codex login status`: "Logged in using ChatGPT" or "Logged in using an API key - …"
/// with exit code 0, "Not logged in" with exit code 1.
fn codex_login(code: Option<i32>, text: &str) -> Login {
    let text = text.to_ascii_lowercase();
    if text.contains("not logged in") {
        Login::LoggedOut
    } else if code == Some(0) && text.contains("logged in") {
        Login::LoggedIn
    } else {
        Login::Unknown
    }
}

/// Folder of tiny wrapper scripts that put every detected tool on the agent's PATH by its
/// plain name, without adding whole application folders (and their DLLs) to PATH.
pub fn write_shims(shim_dir: &Path, tools: &[ToolInfo]) -> std::io::Result<()> {
    std::fs::create_dir_all(shim_dir)?;
    for tool in tools {
        let Some(path) = &tool.path else { continue };
        if tool.source.as_deref() == Some("path") || tool.id == "bash" {
            continue; // already resolvable by name
        }
        let target = Path::new(path);
        let posix_target = path.replace('\\', "/");
        let sh = format!("#!/usr/bin/env bash\nexec \"{posix_target}\" \"$@\"\n");
        let sh_path = shim_dir.join(&tool.bin);
        util::write_atomic(&sh_path, sh.as_bytes())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&sh_path, std::fs::Permissions::from_mode(0o755))?;
        }
        #[cfg(windows)]
        {
            let cmd = format!("@echo off\r\n\"{}\" %*\r\n", target.display());
            util::write_atomic(&shim_dir.join(format!("{}.cmd", tool.bin)), cmd.as_bytes())?;
        }
        let _ = target;
    }
    Ok(())
}

/// PATH for agent processes: the shim folder first, then the inherited PATH.
pub fn agent_path_env(shim_dir: &Path) -> OsString {
    let mut dirs = vec![shim_dir.to_path_buf()];
    if let Some(existing) = std::env::var_os("PATH") {
        dirs.extend(std::env::split_paths(&existing));
    }
    std::env::join_paths(dirs).unwrap_or_default()
}

#[tauri::command]
pub async fn tools_list(state: State<'_, AppState>) -> AppResult<Vec<ToolInfo>> {
    Ok(state.tools().await)
}

#[tauri::command]
pub async fn tools_refresh(state: State<'_, AppState>) -> AppResult<Vec<ToolInfo>> {
    Ok(state.refresh_tools().await)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_claude_auth_status() {
        let now = DateTime::parse_from_rfc3339("2026-12-01T00:00:00Z")
            .unwrap()
            .with_timezone(&Utc);
        let status = |v: Value| claude_login(v.to_string().as_bytes(), now);
        assert_eq!(
            status(
                json!({ "loggedIn": true, "authMethod": "claude.ai", "loginExpiresAt": "2026-12-29T10:00:00.000Z" })
            ),
            Login::LoggedIn
        );
        assert_eq!(
            status(json!({ "loggedIn": true, "authMethod": "api_key", "loginExpiresAt": null })),
            Login::LoggedIn
        );
        // Credentials still on disk, but the login ran out: the agent would fail with a 401.
        assert_eq!(
            status(json!({ "loggedIn": true, "loginExpiresAt": "2026-11-30T23:59:59.000Z" })),
            Login::LoggedOut
        );
        assert_eq!(
            status(json!({ "loggedIn": false, "authMethod": "none", "loginExpiresAt": null })),
            Login::LoggedOut
        );
        assert_eq!(status(json!({ "authMethod": "none" })), Login::Unknown);
        assert_eq!(
            claude_login(b"error: unknown option '--json'", now),
            Login::Unknown
        );
        assert_eq!(claude_login(b"", now), Login::Unknown);
    }

    #[test]
    fn reads_codex_login_status() {
        assert_eq!(
            codex_login(Some(0), "\nLogged in using ChatGPT\n"),
            Login::LoggedIn
        );
        assert_eq!(
            codex_login(Some(0), "Logged in using an API key - sk-proj-***abcd\n"),
            Login::LoggedIn
        );
        assert_eq!(codex_login(Some(1), "Not logged in\n"), Login::LoggedOut);
        assert_eq!(
            codex_login(Some(1), "Error: failed to read config.toml\n"),
            Login::Unknown
        );
        assert_eq!(codex_login(None, ""), Login::Unknown);
    }

    #[tokio::test]
    async fn a_login_check_that_cannot_run_is_unknown() {
        let missing = std::env::temp_dir()
            .join("clipwright-no-such-cli")
            .join("claude");
        assert_eq!(
            login_of("claude", &missing, &["auth", "status", "--json"]).await,
            Login::Unknown
        );
    }

    #[test]
    fn only_agent_clis_have_a_login_check() {
        let checked: Vec<&str> = SPECS
            .iter()
            .filter(|s| !s.login_args.is_empty())
            .map(|s| s.id)
            .collect();
        assert_eq!(checked, ["claude", "codex"]);
    }
}
