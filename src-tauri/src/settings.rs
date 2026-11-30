use std::collections::BTreeMap;
use std::path::Path;

use serde::{Deserialize, Serialize};
use tauri::State;

use crate::error::AppResult;
use crate::state::AppState;
use crate::util;

/// App-level preferences, stored as JSON in the OS config directory.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// "vi" | "en"
    pub language: String,
    /// "system" | "light" | "dark"
    pub theme: String,
    pub last_workspace: Option<String>,
    pub recent_workspaces: Vec<String>,
    /// Manual executable overrides keyed by tool id (see `tools::SPECS`).
    pub tool_paths: BTreeMap<String, String>,
    pub agent: AgentSettings,
    /// Path to a whisper.cpp ggml model used for transcription.
    pub whisper_model: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            language: "vi".into(),
            theme: "system".into(),
            last_workspace: None,
            recent_workspaces: Vec::new(),
            tool_paths: BTreeMap::new(),
            agent: AgentSettings::default(),
            whisper_model: String::new(),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AgentSettings {
    /// Model alias or id passed to `claude --model`; empty uses Claude Code's default.
    pub model: String,
    /// "standard" (accept edits + allowlist) | "auto" | "full"
    pub permission_mode: String,
    /// Extra permission rules appended to the built-in allowlist, e.g. `Bash(magick *)`.
    pub extra_allow: Vec<String>,
    /// Extra text appended to the agent's system prompt.
    pub append_prompt: String,
    /// ArtCraft apps exposed to the agent as MCP servers (tool ids, e.g. "effectcraft").
    pub craft_mcp: Vec<String>,
}

impl Default for AgentSettings {
    fn default() -> Self {
        Self {
            model: String::new(),
            permission_mode: "standard".into(),
            extra_allow: Vec::new(),
            append_prompt: String::new(),
            craft_mcp: Vec::new(),
        }
    }
}

impl Settings {
    pub fn load(path: &Path) -> Self {
        util::read_json(path).unwrap_or_default()
    }

    pub fn save(&self, path: &Path) -> AppResult<()> {
        util::write_json(path, self)
    }

    pub fn push_recent(&mut self, workspace: &str) {
        self.recent_workspaces.retain(|w| w != workspace);
        self.recent_workspaces.insert(0, workspace.to_string());
        self.recent_workspaces.truncate(8);
        self.last_workspace = Some(workspace.to_string());
    }
}

#[tauri::command]
pub fn settings_get(state: State<'_, AppState>) -> Settings {
    state.settings.read().clone()
}

#[tauri::command]
pub async fn settings_set(state: State<'_, AppState>, settings: Settings) -> AppResult<Settings> {
    let tools_changed = state.settings.read().tool_paths != settings.tool_paths;
    {
        let mut current = state.settings.write();
        *current = settings.clone();
    }
    state.save_settings()?;
    if tools_changed {
        state.refresh_tools().await;
    }
    Ok(settings)
}
