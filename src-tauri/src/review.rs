//! Review notes (annotations) stored next to the media file as `<file>.review.json`, so both
//! the app and the agent can read them.

use std::path::PathBuf;

use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::State;

use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::util;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ReviewDoc {
    pub version: u32,
    pub media: String,
    /// Annotation objects; the schema is owned by the UI (see `src/features/review/types.ts`).
    pub annotations: Vec<Value>,
    pub updated_at: Option<String>,
}

fn sidecar(root: &std::path::Path, media: &str) -> AppResult<PathBuf> {
    let abs = util::resolve(root, media)?;
    Ok(PathBuf::from(format!(
        "{}.review.json",
        abs.to_string_lossy()
    )))
}

#[tauri::command]
pub fn review_load(state: State<'_, AppState>, media: String) -> AppResult<ReviewDoc> {
    let path = sidecar(&state.root()?, &media)?;
    if !path.is_file() {
        return Ok(ReviewDoc {
            version: 1,
            media,
            ..Default::default()
        });
    }
    let mut doc: ReviewDoc = util::read_json(&path)?;
    doc.media = media;
    Ok(doc)
}

#[tauri::command]
pub fn review_save(
    state: State<'_, AppState>,
    media: String,
    annotations: Vec<Value>,
) -> AppResult<()> {
    let path = sidecar(&state.root()?, &media)?;
    if annotations.is_empty() {
        if path.is_file() {
            std::fs::remove_file(&path)?;
        }
        return Ok(());
    }
    let doc = ReviewDoc {
        version: 1,
        media,
        annotations,
        updated_at: Some(util::now_iso()),
    };
    util::write_json(&path, &doc)
}

/// Stores an annotated frame (base64 JPEG/PNG) under `.clipwright/snapshots/` and returns
/// its workspace-relative path.
#[tauri::command]
pub fn review_snapshot(
    state: State<'_, AppState>,
    media: String,
    label: String,
    data: String,
) -> AppResult<String> {
    let root = state.root()?;
    util::normalize_rel(&media)?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(data.trim())?;
    let ext = if bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
        "png"
    } else if bytes.starts_with(&[0xFF, 0xD8]) {
        "jpg"
    } else {
        return Err(AppError::Invalid("snapshot must be PNG or JPEG".into()));
    };
    let dir = root
        .join(".clipwright")
        .join("snapshots")
        .join(util::slugify(&media));
    std::fs::create_dir_all(&dir)?;
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S").to_string();
    let path = util::unique_path(
        &dir,
        &format!("{stamp}-{}", util::slugify(&label)),
        Some(ext),
    );
    std::fs::write(&path, bytes)?;
    Ok(util::to_rel(&root, &path).unwrap_or_default())
}
