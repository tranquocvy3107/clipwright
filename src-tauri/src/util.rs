use std::ffi::OsStr;
use std::path::{Component, Path, PathBuf};

use serde::{de::DeserializeOwned, Serialize};

use crate::error::{AppError, AppResult};

/// Validates a workspace-relative path ("a/b.md", "" for the root) and returns it as a
/// relative `PathBuf`. Absolute paths, drive prefixes and `..` are rejected.
pub fn normalize_rel(rel: &str) -> AppResult<PathBuf> {
    let mut out = PathBuf::new();
    for part in rel.split(['/', '\\']) {
        match part {
            "" | "." => continue,
            ".." => return Err(AppError::PathOutside(rel.to_string())),
            p if p.contains(':') => return Err(AppError::PathOutside(rel.to_string())),
            p => {
                // Guard against platform-specific components sneaking through.
                let comp = Path::new(p).components().next();
                match comp {
                    Some(Component::Normal(_)) => out.push(p),
                    _ => return Err(AppError::PathOutside(rel.to_string())),
                }
            }
        }
    }
    Ok(out)
}

/// Resolves a workspace-relative path to an absolute path under `root`.
pub fn resolve(root: &Path, rel: &str) -> AppResult<PathBuf> {
    Ok(root.join(normalize_rel(rel)?))
}

/// Converts an absolute path under `root` into a forward-slash relative path.
pub fn to_rel(root: &Path, abs: &Path) -> Option<String> {
    let rel = abs.strip_prefix(root).ok()?;
    let parts: Vec<String> = rel
        .components()
        .filter_map(|c| match c {
            Component::Normal(s) => Some(s.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect();
    Some(parts.join("/"))
}

/// ASCII slug, Vietnamese-friendly ("Muỗi đốt" -> "muoi-dot").
pub fn slugify(input: &str) -> String {
    let ascii = deunicode::deunicode(input).to_lowercase();
    let mut slug = String::with_capacity(ascii.len());
    let mut dash = false;
    for ch in ascii.chars() {
        if ch.is_ascii_alphanumeric() {
            slug.push(ch);
            dash = false;
        } else if !dash && !slug.is_empty() {
            slug.push('-');
            dash = true;
        }
    }
    let slug = slug.trim_matches('-').to_string();
    let mut slug: String = slug.chars().take(48).collect();
    while slug.ends_with('-') {
        slug.pop();
    }
    if slug.is_empty() {
        "untitled".into()
    } else {
        slug
    }
}

/// Returns `parent/base`, or `parent/base-2`, `-3`… when it already exists.
pub fn unique_path(parent: &Path, base: &str, ext: Option<&str>) -> PathBuf {
    let make = |n: u32| {
        let stem = if n <= 1 {
            base.to_string()
        } else {
            format!("{base}-{n}")
        };
        match ext {
            Some(e) => parent.join(format!("{stem}.{e}")),
            None => parent.join(stem),
        }
    };
    let mut n = 1;
    loop {
        let candidate = make(n);
        if !candidate.exists() {
            return candidate;
        }
        n += 1;
    }
}

pub fn now_iso() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
}

pub fn today() -> String {
    chrono::Local::now().format("%Y-%m-%d").to_string()
}

/// Writes through a temp file + rename so readers never see a half-written file.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let file_name = path.file_name().and_then(OsStr::to_str).unwrap_or("file");
    let tmp = path.with_file_name(format!(".{file_name}.{}.tmp", std::process::id()));
    std::fs::write(&tmp, bytes)?;
    match std::fs::rename(&tmp, path) {
        Ok(()) => Ok(()),
        Err(_) => {
            // Windows can refuse to replace a file that is open elsewhere; fall back.
            std::fs::write(path, bytes)?;
            let _ = std::fs::remove_file(&tmp);
            Ok(())
        }
    }
}

pub fn read_json<T: DeserializeOwned>(path: &Path) -> AppResult<T> {
    let bytes = std::fs::read(path)?;
    Ok(serde_json::from_slice(&bytes)?)
}

pub fn write_json<T: Serialize>(path: &Path, value: &T) -> AppResult<()> {
    let bytes = serde_json::to_vec_pretty(value)?;
    write_atomic(path, &bytes)?;
    Ok(())
}

#[cfg(windows)]
pub const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// A tokio command that never flashes a console window on Windows.
pub fn command(program: impl AsRef<OsStr>) -> tokio::process::Command {
    #[allow(unused_mut)]
    let mut cmd = tokio::process::Command::new(program);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// Blocking variant of [`command`] (used for `taskkill` on Windows).
#[cfg_attr(not(windows), allow(dead_code))]
pub fn std_command(program: impl AsRef<OsStr>) -> std::process::Command {
    #[allow(unused_mut)]
    let mut cmd = std::process::Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// Formats seconds as `mm:ss.s` for labels and prompts.
pub fn fmt_time(t: f64) -> String {
    let t = t.max(0.0);
    let m = (t / 60.0).floor() as u64;
    let s = t - (m as f64) * 60.0;
    format!("{m:02}:{s:04.1}")
}

/// Small stable hash for cache keys (FNV-1a).
pub fn fnv1a(input: &str) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for b in input.as_bytes() {
        hash ^= *b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}")
}

pub fn is_video_ext(ext: &str) -> bool {
    matches!(
        ext.to_ascii_lowercase().as_str(),
        "mp4" | "mov" | "m4v" | "webm" | "mkv" | "avi"
    )
}

pub fn is_image_ext(ext: &str) -> bool {
    matches!(
        ext.to_ascii_lowercase().as_str(),
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp"
    )
}

pub fn is_audio_ext(ext: &str) -> bool {
    matches!(
        ext.to_ascii_lowercase().as_str(),
        "mp3" | "wav" | "m4a" | "aac" | "flac" | "ogg"
    )
}

pub fn is_text_ext(ext: &str) -> bool {
    matches!(
        ext.to_ascii_lowercase().as_str(),
        "md" | "markdown"
            | "txt"
            | "json"
            | "jsonl"
            | "yaml"
            | "yml"
            | "toml"
            | "csv"
            | "srt"
            | "vtt"
            | "js"
            | "mjs"
            | "cjs"
            | "ts"
            | "tsx"
            | "jsx"
            | "css"
            | "html"
            | "py"
            | "sh"
            | "ps1"
            | "xml"
            | "svg"
    )
}

pub fn ext_of(path: &Path) -> String {
    path.extension()
        .and_then(OsStr::to_str)
        .unwrap_or("")
        .to_ascii_lowercase()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_rejects_escapes() {
        assert!(normalize_rel("../x").is_err());
        assert!(normalize_rel("a/../../x").is_err());
        assert!(normalize_rel("C:/Windows").is_err());
        assert!(normalize_rel("a\\..\\b").is_err());
        assert_eq!(normalize_rel("").unwrap(), PathBuf::new());
        assert_eq!(
            normalize_rel("/a//b/./c.md").unwrap(),
            PathBuf::from("a").join("b").join("c.md")
        );
    }

    #[test]
    fn slug_handles_vietnamese() {
        assert_eq!(slugify("Muỗi đốt — sự thật!"), "muoi-dot-su-that");
        assert_eq!(slugify("   "), "untitled");
        assert_eq!(
            slugify("Đây là một tiêu đề rất rất dài để kiểm tra giới hạn độ dài slug"),
            "day-la-mot-tieu-de-rat-rat-dai-de-kiem-tra-gioi"
        );
    }

    #[test]
    fn rel_roundtrip() {
        let root = Path::new("/w");
        assert_eq!(to_rel(root, Path::new("/w/a/b.md")).unwrap(), "a/b.md");
    }

    #[test]
    fn time_format() {
        assert_eq!(fmt_time(0.0), "00:00.0");
        assert_eq!(fmt_time(83.27), "01:23.3");
    }
}
