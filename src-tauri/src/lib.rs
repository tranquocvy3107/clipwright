//! Clipwright desktop backend.

mod agent;
mod dialogs;
mod error;
mod jobs;
mod library;
mod media;
mod review;
mod settings;
mod state;
mod tools;
mod util;
mod vcs;
mod watcher;
mod workspace;

use std::path::PathBuf;

use serde::Serialize;
use tauri::{Manager, RunEvent};
use tauri_plugin_window_state::StateFlags;

use crate::state::AppState;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppInfo {
    name: String,
    version: String,
    platform: String,
    arch: String,
    config_dir: String,
    data_dir: String,
    log_dir: String,
}

#[tauri::command]
fn app_info(app: tauri::AppHandle) -> AppInfo {
    let path = app.path();
    let s = |p: tauri::Result<PathBuf>| {
        p.map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_default()
    };
    AppInfo {
        name: app.package_info().name.clone(),
        version: app.package_info().version.to_string(),
        platform: std::env::consts::OS.into(),
        arch: std::env::consts::ARCH.into(),
        config_dir: s(path.app_config_dir()),
        data_dir: s(path.app_data_dir()),
        log_dir: s(path.app_log_dir()),
    }
}

pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(log::LevelFilter::Info)
                .max_file_size(2_000_000)
                .build(),
        )
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(StateFlags::all() & !StateFlags::VISIBLE)
                .build(),
        )
        .setup(|app| {
            let config_dir = app.path().app_config_dir()?;
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&config_dir)?;
            std::fs::create_dir_all(&data_dir)?;
            app.manage(AppState::new(config_dir.join("settings.json"), data_dir));

            let handle = app.handle().clone();
            let state = handle.state::<AppState>();
            let last = state.settings.read().last_workspace.clone();
            if let Some(last) = last {
                let root = PathBuf::from(&last);
                if root.join(workspace::MARKER).is_file() {
                    if let Err(e) = workspace::open(&handle, &state, root) {
                        log::warn!("could not reopen workspace {last}: {e}");
                    }
                }
            }

            let detect = handle.clone();
            tauri::async_runtime::spawn(async move {
                detect.state::<AppState>().refresh_tools().await;
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_info,
            settings::settings_get,
            settings::settings_set,
            tools::tools_list,
            tools::tools_refresh,
            jobs::jobs_list,
            dialogs::dialog_pick_files,
            dialogs::dialog_pick_folder,
            workspace::workspace_inspect,
            workspace::workspace_create,
            workspace::workspace_open,
            workspace::workspace_current,
            workspace::workspace_info,
            workspace::workspace_close,
            workspace::workspace_repair,
            workspace::fs_tree,
            workspace::fs_read_text,
            workspace::fs_write_text,
            workspace::fs_exists,
            workspace::fs_create_dir,
            workspace::fs_create_file,
            workspace::fs_rename,
            workspace::fs_delete,
            workspace::fs_import,
            workspace::fs_reveal,
            workspace::fs_open_external,
            workspace::os_open_url,
            vcs::vcs_status,
            vcs::vcs_head,
            vcs::vcs_commit,
            vcs::vcs_log,
            vcs::vcs_commit_detail,
            vcs::vcs_file_diff,
            vcs::vcs_file_at,
            vcs::vcs_restore_file,
            vcs::vcs_discard,
            vcs::vcs_tags,
            vcs::vcs_create_tag,
            media::media_probe,
            media::media_frame,
            media::media_thumb,
            library::library_list,
            library::library_get,
            library::library_import_files,
            library::library_import_url,
            library::library_update,
            library::library_delete,
            library::library_prepare,
            library::library_manifest,
            library::library_transcript,
            review::review_load,
            review::review_save,
            review::review_snapshot,
            agent::agent_threads,
            agent::agent_thread_create,
            agent::agent_thread_rename,
            agent::agent_thread_delete,
            agent::agent_thread_events,
            agent::agent_send,
            agent::agent_stop,
            agent::agent_status,
            agent::agent_allow_rule,
            agent::agent_allowed_rules,
            agent::agent_restart,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Clipwright");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            handle.state::<AppState>().agents.kill_all();
        }
    });
}
