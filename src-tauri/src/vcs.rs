//! Version control for the workspace (rules, skills, knowledge) on top of libgit2.
//! Everything works on the working tree directly: the UI commits selected paths and never
//! asks the user to think about the index.

use std::path::Path;

use git2::{
    Commit, DiffOptions, IndexAddOption, ObjectType, Oid, Repository, RepositoryInitOptions,
    Signature, Sort, Status, StatusOptions,
};
use serde::Serialize;
use tauri::State;

use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::util;

const MAX_DIFF_BYTES: usize = 2 * 1024 * 1024;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileChange {
    pub path: String,
    /// "added" | "modified" | "deleted" | "conflicted"
    pub status: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitInfo {
    pub id: String,
    pub short_id: String,
    pub summary: String,
    pub message: String,
    pub author: String,
    /// Unix seconds
    pub time: i64,
    pub tags: Vec<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitFile {
    pub path: String,
    pub status: String,
    pub additions: usize,
    pub deletions: usize,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitDetail {
    pub commit: CommitInfo,
    pub files: Vec<CommitFile>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileDiff {
    pub path: String,
    pub old: Option<String>,
    pub new: Option<String>,
    pub binary: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HeadInfo {
    pub id: String,
    pub short_id: String,
    pub summary: String,
    pub branch: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TagInfo {
    pub name: String,
    pub commit_id: String,
    pub message: Option<String>,
    pub time: i64,
}

pub fn is_repo(root: &Path) -> bool {
    root.join(".git").exists()
}

fn open(root: &Path) -> AppResult<Repository> {
    Ok(Repository::open(root)?)
}

pub fn init(root: &Path) -> AppResult<()> {
    let mut opts = RepositoryInitOptions::new();
    opts.initial_head("main");
    Repository::init_opts(root, &opts)?;
    Ok(())
}

fn signature(repo: &Repository) -> AppResult<Signature<'static>> {
    match repo.signature() {
        Ok(sig) => Ok(sig.to_owned()),
        Err(_) => Ok(Signature::now("Clipwright", "clipwright@localhost")?),
    }
}

fn head_commit(repo: &Repository) -> Option<Commit<'_>> {
    repo.head().ok()?.peel_to_commit().ok()
}

fn short(oid: Oid) -> String {
    oid.to_string().chars().take(7).collect()
}

fn commit_info(c: &Commit<'_>, tags: Vec<String>) -> CommitInfo {
    CommitInfo {
        id: c.id().to_string(),
        short_id: short(c.id()),
        summary: c.summary().ok().flatten().unwrap_or("").to_string(),
        message: c.message().unwrap_or("").trim_end().to_string(),
        author: c.author().name().unwrap_or("").to_string(),
        time: c.time().seconds(),
        tags,
    }
}

fn tag_map(repo: &Repository) -> std::collections::HashMap<Oid, Vec<String>> {
    let mut map: std::collections::HashMap<Oid, Vec<String>> = std::collections::HashMap::new();
    if let Ok(names) = repo.tag_names(None) {
        for name in names.iter().flatten().flatten() {
            if let Ok(obj) = repo.revparse_single(&format!("refs/tags/{name}")) {
                if let Ok(commit) = obj.peel_to_commit() {
                    map.entry(commit.id()).or_default().push(name.to_string());
                }
            }
        }
    }
    map
}

pub fn head(root: &Path) -> AppResult<Option<HeadInfo>> {
    if !is_repo(root) {
        return Ok(None);
    }
    let repo = open(root)?;
    let Ok(head) = repo.head() else {
        return Ok(None);
    };
    let branch = head.shorthand().ok().map(str::to_string);
    let Ok(commit) = head.peel_to_commit() else {
        return Ok(None);
    };
    Ok(Some(HeadInfo {
        id: commit.id().to_string(),
        short_id: short(commit.id()),
        summary: commit.summary().ok().flatten().unwrap_or("").to_string(),
        branch,
    }))
}

pub fn status(root: &Path) -> AppResult<Vec<FileChange>> {
    if !is_repo(root) {
        return Ok(Vec::new());
    }
    let repo = open(root)?;
    let mut opts = StatusOptions::new();
    opts.include_untracked(true)
        .recurse_untracked_dirs(true)
        .include_ignored(false);
    let statuses = repo.statuses(Some(&mut opts))?;
    let mut out = Vec::new();
    for entry in statuses.iter() {
        let s = entry.status();
        let Ok(path) = entry.path() else { continue };
        let status = if s.contains(Status::CONFLICTED) {
            "conflicted"
        } else if s.intersects(Status::WT_NEW | Status::INDEX_NEW) {
            "added"
        } else if s.intersects(Status::WT_DELETED | Status::INDEX_DELETED) {
            "deleted"
        } else if s.intersects(
            Status::WT_MODIFIED
                | Status::INDEX_MODIFIED
                | Status::WT_TYPECHANGE
                | Status::INDEX_TYPECHANGE
                | Status::WT_RENAMED
                | Status::INDEX_RENAMED,
        ) {
            "modified"
        } else {
            continue;
        };
        out.push(FileChange {
            path: path.to_string(),
            status: status.into(),
        });
    }
    out.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(out)
}

/// Commits the given paths (or every change when `paths` is `None`).
pub fn commit(root: &Path, message: &str, paths: Option<&[String]>) -> AppResult<CommitInfo> {
    let message = message.trim();
    if message.is_empty() {
        return Err(AppError::Invalid("commit message is empty".into()));
    }
    let repo = open(root)?;
    let mut index = repo.index()?;
    match paths {
        Some(paths) if !paths.is_empty() => {
            for p in paths {
                let rel = util::normalize_rel(p)?;
                let rel_str = p.replace('\\', "/");
                if root.join(&rel).exists() {
                    index.add_path(Path::new(&rel_str))?;
                } else {
                    index.remove_path(Path::new(&rel_str))?;
                }
            }
        }
        _ => {
            index.add_all(["*"].iter(), IndexAddOption::DEFAULT, None)?;
            index.update_all(["*"].iter(), None)?;
        }
    }
    index.write()?;
    let tree_id = index.write_tree()?;
    let tree = repo.find_tree(tree_id)?;
    let parent = head_commit(&repo);
    if let Some(parent) = &parent {
        if parent.tree_id() == tree_id {
            return Err(AppError::Invalid("nothing to commit".into()));
        }
    }
    let sig = signature(&repo)?;
    let parents: Vec<&Commit<'_>> = parent.iter().collect();
    let oid = repo.commit(Some("HEAD"), &sig, &sig, message, &tree, &parents)?;
    let commit = repo.find_commit(oid)?;
    Ok(commit_info(&commit, Vec::new()))
}

fn touches(repo: &Repository, c: &Commit<'_>, path: &Path) -> AppResult<bool> {
    let current = c.tree()?.get_path(path).ok().map(|e| e.id());
    let previous = if c.parent_count() > 0 {
        c.parent(0)?.tree()?.get_path(path).ok().map(|e| e.id())
    } else {
        None
    };
    let _ = repo;
    Ok(current != previous)
}

pub fn log(
    root: &Path,
    path: Option<&str>,
    limit: usize,
    skip: usize,
) -> AppResult<Vec<CommitInfo>> {
    if !is_repo(root) {
        return Ok(Vec::new());
    }
    let repo = open(root)?;
    if head_commit(&repo).is_none() {
        return Ok(Vec::new());
    }
    let tags = tag_map(&repo);
    let filter = match path {
        Some(p) if !p.is_empty() => Some(util::normalize_rel(p)?),
        _ => None,
    };
    let mut walk = repo.revwalk()?;
    walk.push_head()?;
    walk.set_sorting(Sort::TIME)?;
    let mut out = Vec::new();
    let mut skipped = 0;
    for oid in walk {
        let commit = repo.find_commit(oid?)?;
        if let Some(f) = &filter {
            if !touches(&repo, &commit, f)? {
                continue;
            }
        }
        if skipped < skip {
            skipped += 1;
            continue;
        }
        out.push(commit_info(
            &commit,
            tags.get(&commit.id()).cloned().unwrap_or_default(),
        ));
        if out.len() >= limit {
            break;
        }
    }
    Ok(out)
}

pub fn commit_detail(root: &Path, id: &str) -> AppResult<CommitDetail> {
    let repo = open(root)?;
    let commit = repo.find_commit(Oid::from_str(id)?)?;
    let tree = commit.tree()?;
    let parent_tree = if commit.parent_count() > 0 {
        Some(commit.parent(0)?.tree()?)
    } else {
        None
    };
    let mut opts = DiffOptions::new();
    let diff = repo.diff_tree_to_tree(parent_tree.as_ref(), Some(&tree), Some(&mut opts))?;
    let mut files = Vec::new();
    for (i, delta) in diff.deltas().enumerate() {
        let path = delta
            .new_file()
            .path()
            .or_else(|| delta.old_file().path())
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default();
        let status = match delta.status() {
            git2::Delta::Added => "added",
            git2::Delta::Deleted => "deleted",
            _ => "modified",
        };
        let (additions, deletions) = match git2::Patch::from_diff(&diff, i) {
            Ok(Some(patch)) => patch.line_stats().map(|(_, a, d)| (a, d)).unwrap_or((0, 0)),
            _ => (0, 0),
        };
        files.push(CommitFile {
            path,
            status: status.into(),
            additions,
            deletions,
        });
    }
    let tags = tag_map(&repo)
        .get(&commit.id())
        .cloned()
        .unwrap_or_default();
    Ok(CommitDetail {
        commit: commit_info(&commit, tags),
        files,
    })
}

fn blob_text(
    repo: &Repository,
    commit: &Commit<'_>,
    path: &Path,
) -> AppResult<(Option<String>, bool)> {
    let tree = commit.tree()?;
    let Ok(entry) = tree.get_path(path) else {
        return Ok((None, false));
    };
    if entry.kind() != Some(ObjectType::Blob) {
        return Ok((None, false));
    }
    let blob = repo.find_blob(entry.id())?;
    if blob.is_binary() || blob.content().len() > MAX_DIFF_BYTES {
        return Ok((None, true));
    }
    Ok((
        Some(String::from_utf8_lossy(blob.content()).into_owned()),
        false,
    ))
}

fn workdir_text(root: &Path, rel: &Path) -> AppResult<(Option<String>, bool)> {
    let abs = root.join(rel);
    if !abs.is_file() {
        return Ok((None, false));
    }
    let bytes = std::fs::read(&abs)?;
    if bytes.len() > MAX_DIFF_BYTES || bytes.iter().take(8000).any(|b| *b == 0) {
        return Ok((None, true));
    }
    Ok((Some(String::from_utf8_lossy(&bytes).into_owned()), false))
}

/// Old/new text for a file: working tree vs HEAD (`rev = None`) or a commit vs its parent.
pub fn file_diff(root: &Path, path: &str, rev: Option<&str>) -> AppResult<FileDiff> {
    let rel = util::normalize_rel(path)?;
    let repo = open(root)?;
    let (old, new, binary) = match rev {
        None => {
            let (old, b1) = match head_commit(&repo) {
                Some(head) => blob_text(&repo, &head, &rel)?,
                None => (None, false),
            };
            let (new, b2) = workdir_text(root, &rel)?;
            (old, new, b1 || b2)
        }
        Some(id) => {
            let commit = repo.find_commit(Oid::from_str(id)?)?;
            let (new, b1) = blob_text(&repo, &commit, &rel)?;
            let (old, b2) = if commit.parent_count() > 0 {
                blob_text(&repo, &commit.parent(0)?, &rel)?
            } else {
                (None, false)
            };
            (old, new, b1 || b2)
        }
    };
    Ok(FileDiff {
        path: path.to_string(),
        old,
        new,
        binary,
    })
}

pub fn file_at(root: &Path, path: &str, rev: &str) -> AppResult<Option<String>> {
    let rel = util::normalize_rel(path)?;
    let repo = open(root)?;
    let commit = repo.find_commit(Oid::from_str(rev)?)?;
    Ok(blob_text(&repo, &commit, &rel)?.0)
}

/// Writes the file's content at `rev` into the working tree (deletes it if it did not exist).
pub fn restore_file(root: &Path, path: &str, rev: &str) -> AppResult<()> {
    let rel = util::normalize_rel(path)?;
    let repo = open(root)?;
    let commit = repo.find_commit(Oid::from_str(rev)?)?;
    let tree = commit.tree()?;
    let abs = root.join(&rel);
    match tree.get_path(&rel) {
        Ok(entry) if entry.kind() == Some(ObjectType::Blob) => {
            let blob = repo.find_blob(entry.id())?;
            util::write_atomic(&abs, blob.content())?;
        }
        _ => {
            if abs.exists() {
                trash::delete(&abs)?;
            }
        }
    }
    Ok(())
}

/// Throws away working-tree changes: tracked files go back to HEAD, new files go to the trash.
pub fn discard(root: &Path, paths: &[String]) -> AppResult<()> {
    let repo = open(root)?;
    let head = head_commit(&repo);
    for p in paths {
        let rel = util::normalize_rel(p)?;
        let abs = root.join(&rel);
        let in_head = match &head {
            Some(h) => h.tree()?.get_path(&rel).ok(),
            None => None,
        };
        match in_head {
            Some(entry) if entry.kind() == Some(ObjectType::Blob) => {
                let blob = repo.find_blob(entry.id())?;
                util::write_atomic(&abs, blob.content())?;
            }
            _ => {
                if abs.exists() {
                    trash::delete(&abs)?;
                }
            }
        }
    }
    Ok(())
}

pub fn tags(root: &Path) -> AppResult<Vec<TagInfo>> {
    if !is_repo(root) {
        return Ok(Vec::new());
    }
    let repo = open(root)?;
    let mut out = Vec::new();
    for name in repo.tag_names(None)?.iter().flatten().flatten() {
        let Ok(obj) = repo.revparse_single(&format!("refs/tags/{name}")) else {
            continue;
        };
        let message = obj
            .as_tag()
            .and_then(|t| t.message().ok().flatten())
            .map(|m| m.trim().to_string());
        let Ok(commit) = obj.peel_to_commit() else {
            continue;
        };
        out.push(TagInfo {
            name: name.to_string(),
            commit_id: commit.id().to_string(),
            message,
            time: commit.time().seconds(),
        });
    }
    out.sort_by_key(|t| std::cmp::Reverse(t.time));
    Ok(out)
}

pub fn create_tag(root: &Path, name: &str, message: &str) -> AppResult<TagInfo> {
    let name = name.trim();
    if name.is_empty() || name.contains(char::is_whitespace) || name.contains("..") {
        return Err(AppError::Invalid("tag name must be a single word".into()));
    }
    let repo = open(root)?;
    let head = head_commit(&repo).ok_or_else(|| AppError::Invalid("no commits yet".into()))?;
    let sig = signature(&repo)?;
    repo.tag(name, head.as_object(), &sig, message, false)?;
    Ok(TagInfo {
        name: name.into(),
        commit_id: head.id().to_string(),
        message: Some(message.to_string()),
        time: head.time().seconds(),
    })
}

// ---------------------------------------------------------------- commands

#[tauri::command]
pub fn vcs_status(state: State<'_, AppState>) -> AppResult<Vec<FileChange>> {
    status(&state.root()?)
}

#[tauri::command]
pub fn vcs_head(state: State<'_, AppState>) -> AppResult<Option<HeadInfo>> {
    head(&state.root()?)
}

#[tauri::command]
pub fn vcs_commit(
    state: State<'_, AppState>,
    message: String,
    paths: Option<Vec<String>>,
) -> AppResult<CommitInfo> {
    commit(&state.root()?, &message, paths.as_deref())
}

#[tauri::command]
pub fn vcs_log(
    state: State<'_, AppState>,
    path: Option<String>,
    limit: Option<usize>,
    skip: Option<usize>,
) -> AppResult<Vec<CommitInfo>> {
    log(
        &state.root()?,
        path.as_deref(),
        limit.unwrap_or(100),
        skip.unwrap_or(0),
    )
}

#[tauri::command]
pub fn vcs_commit_detail(state: State<'_, AppState>, id: String) -> AppResult<CommitDetail> {
    commit_detail(&state.root()?, &id)
}

#[tauri::command]
pub fn vcs_file_diff(
    state: State<'_, AppState>,
    path: String,
    rev: Option<String>,
) -> AppResult<FileDiff> {
    file_diff(&state.root()?, &path, rev.as_deref())
}

#[tauri::command]
pub fn vcs_file_at(
    state: State<'_, AppState>,
    path: String,
    rev: String,
) -> AppResult<Option<String>> {
    file_at(&state.root()?, &path, &rev)
}

#[tauri::command]
pub fn vcs_restore_file(state: State<'_, AppState>, path: String, rev: String) -> AppResult<()> {
    restore_file(&state.root()?, &path, &rev)
}

#[tauri::command]
pub fn vcs_discard(state: State<'_, AppState>, paths: Vec<String>) -> AppResult<()> {
    discard(&state.root()?, &paths)
}

#[tauri::command]
pub fn vcs_tags(state: State<'_, AppState>) -> AppResult<Vec<TagInfo>> {
    tags(&state.root()?)
}

#[tauri::command]
pub fn vcs_create_tag(
    state: State<'_, AppState>,
    name: String,
    message: String,
) -> AppResult<TagInfo> {
    create_tag(&state.root()?, &name, &message)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        init(dir.path()).unwrap();
        let repo = Repository::open(dir.path()).unwrap();
        let mut cfg = repo.config().unwrap();
        cfg.set_str("user.name", "Test").unwrap();
        cfg.set_str("user.email", "test@example.com").unwrap();
        dir
    }

    #[test]
    fn commit_status_log_diff_restore() {
        let dir = setup();
        let root = dir.path();
        std::fs::create_dir_all(root.join("knowledge")).unwrap();
        std::fs::write(root.join("knowledge/hooks.md"), "v1\n").unwrap();
        assert_eq!(status(root).unwrap().len(), 1);

        let first = commit(root, "first", None).unwrap();
        assert!(status(root).unwrap().is_empty());
        assert!(
            commit(root, "again", None).is_err(),
            "empty commit must fail"
        );

        std::fs::write(root.join("knowledge/hooks.md"), "v2\n").unwrap();
        std::fs::write(root.join("AGENTS.md"), "rules\n").unwrap();
        let changes = status(root).unwrap();
        assert_eq!(changes.len(), 2);

        let diff = file_diff(root, "knowledge/hooks.md", None).unwrap();
        assert_eq!(diff.old.as_deref(), Some("v1\n"));
        assert_eq!(diff.new.as_deref(), Some("v2\n"));

        // Commit only one path; the other stays pending.
        let second = commit(
            root,
            "update hooks",
            Some(&["knowledge/hooks.md".to_string()]),
        )
        .unwrap();
        assert_eq!(status(root).unwrap().len(), 1);

        let history = log(root, Some("knowledge/hooks.md"), 10, 0).unwrap();
        assert_eq!(history.len(), 2);
        assert_eq!(history[0].id, second.id);

        let detail = commit_detail(root, &second.id).unwrap();
        assert_eq!(detail.files.len(), 1);
        assert_eq!(detail.files[0].additions, 1);

        restore_file(root, "knowledge/hooks.md", &first.id).unwrap();
        assert_eq!(
            std::fs::read_to_string(root.join("knowledge/hooks.md")).unwrap(),
            "v1\n"
        );
        discard(root, &["knowledge/hooks.md".to_string()]).unwrap();
        assert_eq!(
            std::fs::read_to_string(root.join("knowledge/hooks.md")).unwrap(),
            "v2\n"
        );

        create_tag(root, "rules-v1", "first ruleset").unwrap();
        assert_eq!(tags(root).unwrap()[0].name, "rules-v1");
        assert_eq!(head(root).unwrap().unwrap().branch.as_deref(), Some("main"));
    }
}
