use std::collections::HashMap;

use parking_lot::Mutex;
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use crate::state::AppState;
use crate::util;

/// A long-running background task (e.g. preparing a reference video), reported to the UI
/// through `job://update` events.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JobInfo {
    pub id: String,
    pub kind: String,
    pub subject: String,
    /// "running" | "done" | "error"
    pub status: String,
    pub step: String,
    pub progress: f32,
    pub message: Option<String>,
    pub error: Option<String>,
    pub started_at: String,
}

#[derive(Default)]
pub struct Jobs {
    map: Mutex<HashMap<String, JobInfo>>,
}

impl Jobs {
    pub fn start(&self, app: &AppHandle, kind: &str, subject: &str) -> JobInfo {
        let job = JobInfo {
            id: uuid::Uuid::new_v4().to_string(),
            kind: kind.into(),
            subject: subject.into(),
            status: "running".into(),
            step: "start".into(),
            progress: 0.0,
            message: None,
            error: None,
            started_at: util::now_iso(),
        };
        self.map.lock().insert(job.id.clone(), job.clone());
        let _ = app.emit("job://update", &job);
        job
    }

    pub fn update(
        &self,
        app: &AppHandle,
        id: &str,
        step: &str,
        progress: f32,
        message: Option<String>,
    ) {
        let snapshot = {
            let mut map = self.map.lock();
            let Some(job) = map.get_mut(id) else { return };
            job.step = step.into();
            job.progress = progress.clamp(0.0, 1.0);
            job.message = message;
            job.clone()
        };
        let _ = app.emit("job://update", &snapshot);
    }

    pub fn finish(&self, app: &AppHandle, id: &str, error: Option<String>) {
        let snapshot = {
            let mut map = self.map.lock();
            let Some(job) = map.get_mut(id) else { return };
            job.status = if error.is_some() {
                "error".into()
            } else {
                "done".into()
            };
            job.progress = 1.0;
            job.error = error;
            job.clone()
        };
        let _ = app.emit("job://update", &snapshot);
    }

    pub fn running_for(&self, kind: &str, subject: &str) -> Option<JobInfo> {
        self.map
            .lock()
            .values()
            .find(|j| j.status == "running" && j.kind == kind && j.subject == subject)
            .cloned()
    }

    pub fn list(&self) -> Vec<JobInfo> {
        let mut jobs: Vec<JobInfo> = self.map.lock().values().cloned().collect();
        jobs.sort_by(|a, b| b.started_at.cmp(&a.started_at));
        jobs
    }
}

#[tauri::command]
pub fn jobs_list(state: State<'_, AppState>) -> Vec<JobInfo> {
    state.jobs.list()
}
