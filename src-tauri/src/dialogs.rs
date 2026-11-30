//! Native file pickers via `rfd`. Dialogs run on the main thread, which GTK requires on
//! Linux and which keeps them modal to the main window on Windows.

use serde::Deserialize;
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DialogFilter {
    pub name: String,
    pub extensions: Vec<String>,
}

fn base_dialog(app: &AppHandle, title: Option<String>) -> rfd::FileDialog {
    let mut dialog = rfd::FileDialog::new();
    if let Some(title) = title {
        dialog = dialog.set_title(title);
    }
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.set_parent(&window);
    }
    dialog
}

#[tauri::command]
pub async fn dialog_pick_files(
    app: AppHandle,
    title: Option<String>,
    filters: Vec<DialogFilter>,
    multiple: bool,
) -> AppResult<Vec<String>> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let handle = app.clone();
    app.run_on_main_thread(move || {
        let mut dialog = base_dialog(&handle, title);
        for f in &filters {
            dialog = dialog.add_filter(&f.name, &f.extensions);
        }
        let picked = if multiple {
            dialog.pick_files().unwrap_or_default()
        } else {
            dialog.pick_file().map(|p| vec![p]).unwrap_or_default()
        };
        let _ = tx.send(picked);
    })?;
    let picked = rx
        .await
        .map_err(|_| AppError::other("dialog was closed unexpectedly"))?;
    Ok(picked
        .into_iter()
        .map(|p| p.to_string_lossy().into_owned())
        .collect())
}

#[tauri::command]
pub async fn dialog_pick_folder(
    app: AppHandle,
    title: Option<String>,
) -> AppResult<Option<String>> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let handle = app.clone();
    app.run_on_main_thread(move || {
        let picked = base_dialog(&handle, title).pick_folder();
        let _ = tx.send(picked);
    })?;
    let picked = rx
        .await
        .map_err(|_| AppError::other("dialog was closed unexpectedly"))?;
    Ok(picked.map(|p| p.to_string_lossy().into_owned()))
}
