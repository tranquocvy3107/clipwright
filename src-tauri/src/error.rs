use serde::{Serialize, Serializer};

/// Every command returns `AppResult<T>`; errors reach the UI as `{ code, message }`.
#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("No workspace is open")]
    NoWorkspace,
    #[error("Path is outside the workspace: {0}")]
    PathOutside(String),
    #[error("Not found: {0}")]
    NotFound(String),
    #[error("Invalid input: {0}")]
    Invalid(String),
    #[error("Required tool is not installed or not found: {0}")]
    MissingTool(String),
    #[error("{0}")]
    Io(#[from] std::io::Error),
    #[error("{0}")]
    Json(#[from] serde_json::Error),
    #[error("{0}")]
    Git(#[from] git2::Error),
    #[error("{0}")]
    Tauri(#[from] tauri::Error),
    #[error("{0}")]
    Other(String),
}

impl AppError {
    pub fn code(&self) -> &'static str {
        match self {
            AppError::NoWorkspace => "no_workspace",
            AppError::PathOutside(_) => "path_outside",
            AppError::NotFound(_) => "not_found",
            AppError::Invalid(_) => "invalid",
            AppError::MissingTool(_) => "missing_tool",
            AppError::Io(_) => "io",
            AppError::Json(_) => "json",
            AppError::Git(_) => "git",
            AppError::Tauri(_) => "tauri",
            AppError::Other(_) => "other",
        }
    }

    pub fn other(msg: impl Into<String>) -> Self {
        AppError::Other(msg.into())
    }
}

impl From<image::ImageError> for AppError {
    fn from(e: image::ImageError) -> Self {
        AppError::Other(format!("image: {e}"))
    }
}

impl From<trash::Error> for AppError {
    fn from(e: trash::Error) -> Self {
        AppError::Other(format!("trash: {e}"))
    }
}

impl From<base64::DecodeError> for AppError {
    fn from(e: base64::DecodeError) -> Self {
        AppError::Invalid(format!("base64: {e}"))
    }
}

impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let mut s = serializer.serialize_struct("AppError", 2)?;
        s.serialize_field("code", self.code())?;
        s.serialize_field("message", &self.to_string())?;
        s.end()
    }
}

pub type AppResult<T> = Result<T, AppError>;
