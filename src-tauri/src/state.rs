use std::path::PathBuf;

use parking_lot::{Mutex, RwLock};

use crate::agent::AgentManager;
use crate::error::{AppError, AppResult};
use crate::jobs::Jobs;
use crate::settings::Settings;
use crate::tools::{self, ToolInfo};
use crate::watcher::WatcherHandle;

pub struct AppState {
    pub settings: RwLock<Settings>,
    pub settings_path: PathBuf,
    /// App data folder (shims, caches that are not workspace-specific).
    pub data_dir: PathBuf,
    pub workspace: RwLock<Option<PathBuf>>,
    pub watcher: Mutex<Option<WatcherHandle>>,
    tools: tokio::sync::RwLock<Option<Vec<ToolInfo>>>,
    pub agents: AgentManager,
    pub jobs: Jobs,
}

impl AppState {
    pub fn new(settings_path: PathBuf, data_dir: PathBuf) -> Self {
        let settings = Settings::load(&settings_path);
        Self {
            settings: RwLock::new(settings),
            settings_path,
            data_dir,
            workspace: RwLock::new(None),
            watcher: Mutex::new(None),
            tools: tokio::sync::RwLock::new(None),
            agents: AgentManager::default(),
            jobs: Jobs::default(),
        }
    }

    /// Root of the open workspace.
    pub fn root(&self) -> AppResult<PathBuf> {
        self.workspace.read().clone().ok_or(AppError::NoWorkspace)
    }

    pub fn save_settings(&self) -> AppResult<()> {
        let settings = self.settings.read().clone();
        settings.save(&self.settings_path)
    }

    pub fn shim_dir(&self) -> PathBuf {
        self.data_dir.join("bin")
    }

    /// Detected tools, running detection on first use.
    pub async fn tools(&self) -> Vec<ToolInfo> {
        if let Some(list) = self.tools.read().await.as_ref() {
            return list.clone();
        }
        self.refresh_tools().await
    }

    pub async fn refresh_tools(&self) -> Vec<ToolInfo> {
        let overrides = self.settings.read().tool_paths.clone();
        let list = tools::detect_all(&overrides).await;
        if let Err(e) = tools::write_shims(&self.shim_dir(), &list) {
            log::warn!("could not write tool shims: {e}");
        }
        *self.tools.write().await = Some(list.clone());
        list
    }

    pub async fn tool_path(&self, id: &str) -> Option<PathBuf> {
        self.tools()
            .await
            .into_iter()
            .find(|t| t.id == id)
            .and_then(|t| t.path)
            .map(PathBuf::from)
    }

    pub async fn require_tool(&self, id: &str) -> AppResult<PathBuf> {
        self.tool_path(id)
            .await
            .ok_or_else(|| AppError::MissingTool(id.to_string()))
    }
}
