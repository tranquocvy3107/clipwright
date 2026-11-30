use std::collections::BTreeSet;
use std::path::{Component, PathBuf};
use std::time::Duration;

use notify_debouncer_full::notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_full::{new_debouncer, DebounceEventResult, Debouncer, RecommendedCache};
use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::error::{AppError, AppResult};
use crate::util;

pub struct WatcherHandle {
    _inner: Debouncer<RecommendedWatcher, RecommendedCache>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ChangedPayload {
    paths: Vec<String>,
    git: bool,
}

/// Watches the workspace and emits `workspace://changed` with relative paths, skipping
/// noisy internals (agent transcripts, caches, extracted frames).
pub fn start(app: AppHandle, root: PathBuf) -> AppResult<WatcherHandle> {
    let root_for_cb = root.clone();
    let mut debouncer = new_debouncer(
        Duration::from_millis(350),
        None,
        move |result: DebounceEventResult| {
            let Ok(events) = result else { return };
            let mut paths = BTreeSet::new();
            let mut git = false;
            for event in events {
                for path in &event.paths {
                    let Some(rel) = util::to_rel(&root_for_cb, path) else {
                        continue;
                    };
                    if rel.is_empty() {
                        continue;
                    }
                    let first = path
                        .strip_prefix(&root_for_cb)
                        .ok()
                        .and_then(|p| p.components().next())
                        .and_then(|c| match c {
                            Component::Normal(s) => Some(s.to_string_lossy().into_owned()),
                            _ => None,
                        })
                        .unwrap_or_default();
                    if first == ".git" {
                        if rel.ends_with("HEAD") || rel.ends_with("index") || rel.contains("/refs/")
                        {
                            git = true;
                        }
                        continue;
                    }
                    if is_noise(&rel) {
                        continue;
                    }
                    if paths.len() < 300 {
                        paths.insert(rel);
                    }
                }
            }
            if paths.is_empty() && !git {
                return;
            }
            let _ = app.emit(
                "workspace://changed",
                ChangedPayload {
                    paths: paths.into_iter().collect(),
                    git,
                },
            );
        },
    )
    .map_err(|e| AppError::other(format!("watcher: {e}")))?;
    debouncer
        .watch(&root, RecursiveMode::Recursive)
        .map_err(|e| AppError::other(format!("watcher: {e}")))?;
    Ok(WatcherHandle { _inner: debouncer })
}

fn is_noise(rel: &str) -> bool {
    let name = rel.rsplit('/').next().unwrap_or(rel);
    rel.starts_with(".clipwright/threads")
        || rel.starts_with(".clipwright/cache")
        || rel.contains("/node_modules/")
        || rel.starts_with("node_modules/")
        || rel.contains("/frames/")
        || rel.contains("/sheets/")
        || (name.starts_with('.') && name.ends_with(".tmp"))
}
