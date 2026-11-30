//! The workspace: a private folder (and git repository) that holds rules, skills,
//! knowledge, reference videos and video projects.

use std::path::{Path, PathBuf};

use include_dir::{include_dir, Dir};
use serde::Serialize;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;

use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::{util, vcs, watcher};

static TEMPLATE: Dir<'_> = include_dir!("$CARGO_MANIFEST_DIR/templates/workspace");

pub const MARKER: &str = ".clipwright/workspace.json";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderInspect {
    pub exists: bool,
    pub is_dir: bool,
    pub is_empty: bool,
    pub is_workspace: bool,
    pub is_git: bool,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceStats {
    pub library: usize,
    pub analyzed: usize,
    pub projects: usize,
    pub skills: usize,
    pub docs: usize,
    pub changes: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceInfo {
    pub root: String,
    pub name: String,
    pub separator: String,
    pub created: Vec<String>,
    pub head: Option<vcs::HeadInfo>,
    pub stats: WorkspaceStats,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TreeNode {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    /// Milliseconds since the Unix epoch.
    pub modified: i64,
    pub ext: String,
    pub children: Option<Vec<TreeNode>>,
}

/// Copies template files that do not exist yet. Never overwrites user files.
pub fn bootstrap(root: &Path) -> AppResult<Vec<String>> {
    let mut created = Vec::new();
    extract(&TEMPLATE, root, &mut created)?;
    for dir in ["library", "projects", "assets", ".clipwright"] {
        std::fs::create_dir_all(root.join(dir))?;
    }
    let marker = root.join(MARKER);
    if !marker.exists() {
        util::write_json(
            &marker,
            &serde_json::json!({ "app": "clipwright", "version": 1, "createdAt": util::now_iso() }),
        )?;
    }
    Ok(created)
}

fn extract(dir: &Dir<'_>, root: &Path, created: &mut Vec<String>) -> AppResult<()> {
    for file in dir.files() {
        // Template dotfiles are stored with a leading underscore so they do not affect
        // the app repository itself (e.g. `_gitignore` becomes `.gitignore`).
        let rel = file.path();
        let name = rel
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        let target_name = match name.as_str() {
            "_gitignore" => ".gitignore".to_string(),
            "_gitattributes" => ".gitattributes".to_string(),
            other => other.to_string(),
        };
        let rel_target = rel.with_file_name(&target_name);
        let dest = root.join(&rel_target);
        if dest.exists() {
            continue;
        }
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(&dest, file.contents())?;
        created.push(rel_target.to_string_lossy().replace('\\', "/"));
    }
    for sub in dir.dirs() {
        extract(sub, root, created)?;
    }
    Ok(())
}

fn absolute(path: &str) -> AppResult<PathBuf> {
    let p = PathBuf::from(path.trim());
    if p.as_os_str().is_empty() {
        return Err(AppError::Invalid("empty path".into()));
    }
    Ok(std::path::absolute(p)?)
}

pub fn inspect(path: &Path) -> FolderInspect {
    let exists = path.exists();
    let is_dir = path.is_dir();
    let is_empty = is_dir
        && std::fs::read_dir(path)
            .map(|mut d| d.next().is_none())
            .unwrap_or(false);
    FolderInspect {
        exists,
        is_dir,
        is_empty,
        is_workspace: path.join(MARKER).is_file(),
        is_git: path.join(".git").exists(),
    }
}

fn count_dirs_with(dir: &Path, marker: &str) -> usize {
    std::fs::read_dir(dir)
        .map(|it| {
            it.flatten()
                .filter(|e| e.path().join(marker).is_file())
                .count()
        })
        .unwrap_or(0)
}

pub fn stats(root: &Path) -> WorkspaceStats {
    let library_dir = root.join("library");
    let library = count_dirs_with(&library_dir, "item.json");
    let analyzed = count_dirs_with(&library_dir, "analysis.md");
    let projects = std::fs::read_dir(root.join("projects"))
        .map(|it| it.flatten().filter(|e| e.path().is_dir()).count())
        .unwrap_or(0);
    let skills = count_dirs_with(&root.join(".claude").join("skills"), "SKILL.md");
    let docs = walkdir::WalkDir::new(root.join("knowledge"))
        .into_iter()
        .flatten()
        .filter(|e| e.file_type().is_file() && util::ext_of(e.path()) == "md")
        .count();
    let changes = vcs::status(root).map(|s| s.len()).unwrap_or(0);
    WorkspaceStats {
        library,
        analyzed,
        projects,
        skills,
        docs,
        changes,
    }
}

pub fn info(root: &Path, created: Vec<String>) -> AppResult<WorkspaceInfo> {
    Ok(WorkspaceInfo {
        root: root.to_string_lossy().into_owned(),
        name: root
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| "workspace".into()),
        separator: std::path::MAIN_SEPARATOR.to_string(),
        created,
        head: vcs::head(root).unwrap_or(None),
        stats: stats(root),
    })
}

pub fn open(app: &AppHandle, state: &AppState, root: PathBuf) -> AppResult<WorkspaceInfo> {
    if !root.is_dir() {
        return Err(AppError::NotFound(root.to_string_lossy().into_owned()));
    }
    let created = bootstrap(&root)?;
    if !vcs::is_repo(&root) {
        vcs::init(&root)?;
        let _ = vcs::commit(&root, "Khởi tạo workspace Clipwright", None);
    }
    state.agents.kill_all();
    *state.watcher.lock() = None;
    *state.workspace.write() = Some(root.clone());
    app.asset_protocol_scope().allow_directory(&root, true)?;
    match watcher::start(app.clone(), root.clone()) {
        Ok(handle) => *state.watcher.lock() = Some(handle),
        Err(e) => log::warn!("file watcher unavailable: {e}"),
    }
    {
        let mut settings = state.settings.write();
        settings.push_recent(&root.to_string_lossy());
    }
    state.save_settings()?;
    info(&root, created)
}

fn is_hidden_noise(name: &str) -> bool {
    matches!(
        name,
        ".git" | ".clipwright" | "node_modules" | ".DS_Store" | "Thumbs.db" | "desktop.ini"
    ) || name.ends_with(".review.json")
        || (name.starts_with('.') && name.ends_with(".tmp"))
}

fn accept_file(filter: &str, ext: &str) -> bool {
    match filter {
        "media" => {
            util::is_video_ext(ext)
                || util::is_image_ext(ext)
                || util::is_audio_ext(ext)
                || ext == "md"
        }
        "text" => util::is_text_ext(ext),
        _ => true,
    }
}

fn build_tree(root: &Path, dir: &Path, filter: &str, depth: usize) -> Vec<TreeNode> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut nodes = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if is_hidden_noise(&name) {
            continue;
        }
        let path = entry.path();
        let Ok(meta) = entry.metadata() else { continue };
        let modified = meta
            .modified()
            .ok()
            .and_then(|m| m.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        let rel = util::to_rel(root, &path).unwrap_or_default();
        if meta.is_dir() {
            let children = if depth < 12 {
                build_tree(root, &path, filter, depth + 1)
            } else {
                Vec::new()
            };
            nodes.push(TreeNode {
                name,
                path: rel,
                is_dir: true,
                size: 0,
                modified,
                ext: String::new(),
                children: Some(children),
            });
        } else {
            let ext = util::ext_of(&path);
            if !accept_file(filter, &ext) {
                continue;
            }
            nodes.push(TreeNode {
                name,
                path: rel,
                is_dir: false,
                size: meta.len(),
                modified,
                ext,
                children: None,
            });
        }
    }
    nodes.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    nodes
}

// ---------------------------------------------------------------- commands

#[tauri::command]
pub fn workspace_inspect(path: String) -> AppResult<FolderInspect> {
    Ok(inspect(&absolute(&path)?))
}

#[tauri::command]
pub fn workspace_create(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> AppResult<WorkspaceInfo> {
    let root = absolute(&path)?;
    let check = inspect(&root);
    if check.exists && !(check.is_dir && check.is_empty) {
        return Err(AppError::Invalid(
            "folder already exists and is not empty".into(),
        ));
    }
    std::fs::create_dir_all(&root)?;
    open(&app, &state, root)
}

#[tauri::command]
pub fn workspace_open(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> AppResult<WorkspaceInfo> {
    open(&app, &state, absolute(&path)?)
}

#[tauri::command]
pub fn workspace_current(state: State<'_, AppState>) -> AppResult<Option<WorkspaceInfo>> {
    match state.workspace.read().clone() {
        Some(root) => Ok(Some(info(&root, Vec::new())?)),
        None => Ok(None),
    }
}

#[tauri::command]
pub fn workspace_info(state: State<'_, AppState>) -> AppResult<WorkspaceInfo> {
    info(&state.root()?, Vec::new())
}

#[tauri::command]
pub fn workspace_close(state: State<'_, AppState>) -> AppResult<()> {
    state.agents.kill_all();
    *state.watcher.lock() = None;
    *state.workspace.write() = None;
    state.settings.write().last_workspace = None;
    state.save_settings()
}

#[tauri::command]
pub fn workspace_repair(state: State<'_, AppState>) -> AppResult<Vec<String>> {
    bootstrap(&state.root()?)
}

#[tauri::command]
pub fn fs_tree(
    state: State<'_, AppState>,
    path: String,
    filter: Option<String>,
) -> AppResult<Vec<TreeNode>> {
    let root = state.root()?;
    let dir = util::resolve(&root, &path)?;
    if !dir.is_dir() {
        return Ok(Vec::new());
    }
    Ok(build_tree(
        &root,
        &dir,
        filter.as_deref().unwrap_or("all"),
        0,
    ))
}

#[tauri::command]
pub fn fs_read_text(state: State<'_, AppState>, path: String) -> AppResult<String> {
    let abs = util::resolve(&state.root()?, &path)?;
    let meta = std::fs::metadata(&abs).map_err(|_| AppError::NotFound(path.clone()))?;
    if meta.len() > 8 * 1024 * 1024 {
        return Err(AppError::Invalid(
            "file is too large to open as text".into(),
        ));
    }
    let bytes = std::fs::read(&abs)?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

#[tauri::command]
pub fn fs_write_text(state: State<'_, AppState>, path: String, content: String) -> AppResult<()> {
    let abs = util::resolve(&state.root()?, &path)?;
    util::write_atomic(&abs, content.as_bytes())?;
    Ok(())
}

#[tauri::command]
pub fn fs_exists(state: State<'_, AppState>, path: String) -> AppResult<bool> {
    Ok(util::resolve(&state.root()?, &path)?.exists())
}

#[tauri::command]
pub fn fs_create_dir(state: State<'_, AppState>, path: String) -> AppResult<()> {
    let abs = util::resolve(&state.root()?, &path)?;
    if abs.exists() {
        return Err(AppError::Invalid(format!("{path} already exists")));
    }
    std::fs::create_dir_all(abs)?;
    Ok(())
}

#[tauri::command]
pub fn fs_create_file(
    state: State<'_, AppState>,
    path: String,
    content: Option<String>,
) -> AppResult<()> {
    let abs = util::resolve(&state.root()?, &path)?;
    if abs.exists() {
        return Err(AppError::Invalid(format!("{path} already exists")));
    }
    util::write_atomic(&abs, content.unwrap_or_default().as_bytes())?;
    Ok(())
}

#[tauri::command]
pub fn fs_rename(state: State<'_, AppState>, from: String, to: String) -> AppResult<()> {
    let root = state.root()?;
    let src = util::resolve(&root, &from)?;
    let dst = util::resolve(&root, &to)?;
    if !src.exists() {
        return Err(AppError::NotFound(from));
    }
    if dst.exists() {
        return Err(AppError::Invalid(format!("{to} already exists")));
    }
    if let Some(parent) = dst.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::rename(&src, &dst)?;
    // Keep review notes attached to renamed media.
    let review_src = PathBuf::from(format!("{}.review.json", src.to_string_lossy()));
    if review_src.exists() {
        let _ = std::fs::rename(
            &review_src,
            format!("{}.review.json", dst.to_string_lossy()),
        );
    }
    Ok(())
}

#[tauri::command]
pub fn fs_delete(state: State<'_, AppState>, path: String) -> AppResult<()> {
    let root = state.root()?;
    let abs = util::resolve(&root, &path)?;
    if abs == root {
        return Err(AppError::Invalid(
            "refusing to delete the workspace root".into(),
        ));
    }
    if abs.exists() {
        trash::delete(&abs)?;
    }
    Ok(())
}

/// Copies external files into a workspace folder; returns the new relative paths.
#[tauri::command]
pub async fn fs_import(
    state: State<'_, AppState>,
    sources: Vec<String>,
    dest: String,
) -> AppResult<Vec<String>> {
    let root = state.root()?;
    let dest_dir = util::resolve(&root, &dest)?;
    tokio::fs::create_dir_all(&dest_dir).await?;
    let mut out = Vec::new();
    for src in sources {
        let src = PathBuf::from(src);
        if !src.is_file() {
            continue;
        }
        let stem = src
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_else(|| "file".into());
        let ext = util::ext_of(&src);
        let target = util::unique_path(
            &dest_dir,
            &stem,
            if ext.is_empty() {
                None
            } else {
                Some(ext.as_str())
            },
        );
        tokio::fs::copy(&src, &target).await?;
        if let Some(rel) = util::to_rel(&root, &target) {
            out.push(rel);
        }
    }
    Ok(out)
}

#[tauri::command]
pub fn fs_reveal(app: AppHandle, state: State<'_, AppState>, path: String) -> AppResult<()> {
    let abs = util::resolve(&state.root()?, &path)?;
    app.opener()
        .reveal_item_in_dir(abs)
        .map_err(|e| AppError::other(e.to_string()))
}

#[tauri::command]
pub fn fs_open_external(app: AppHandle, state: State<'_, AppState>, path: String) -> AppResult<()> {
    let abs = util::resolve(&state.root()?, &path)?;
    app.opener()
        .open_path(abs.to_string_lossy().into_owned(), None::<&str>)
        .map_err(|e| AppError::other(e.to_string()))
}

#[tauri::command]
pub fn os_open_url(app: AppHandle, url: String) -> AppResult<()> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err(AppError::Invalid("only http(s) links can be opened".into()));
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| AppError::other(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn collect(dir: &Dir<'_>, out: &mut Vec<String>) {
        for f in dir.files() {
            out.push(f.path().to_string_lossy().replace('\\', "/"));
        }
        for d in dir.dirs() {
            collect(d, out);
        }
    }

    #[test]
    fn template_contains_core_files() {
        let mut names = Vec::new();
        collect(&TEMPLATE, &mut names);
        for required in [
            "AGENTS.md",
            "CLAUDE.md",
            "_gitignore",
            ".claude/skills/video-analysis/SKILL.md",
        ] {
            assert!(
                names.iter().any(|n| n == required),
                "template is missing {required}: {names:?}"
            );
        }
    }

    #[test]
    fn bootstrap_is_idempotent_and_never_overwrites() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let created = bootstrap(root).unwrap();
        assert!(created.contains(&".gitignore".to_string()));
        assert!(root
            .join(".claude/skills/video-analysis/SKILL.md")
            .is_file());
        std::fs::write(root.join("AGENTS.md"), "custom").unwrap();
        let again = bootstrap(root).unwrap();
        assert!(again.is_empty());
        assert_eq!(
            std::fs::read_to_string(root.join("AGENTS.md")).unwrap(),
            "custom"
        );
    }
}
