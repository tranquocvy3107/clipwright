//! Reference-video library: import (file or URL), and the preparation pipeline that turns a
//! video into material an agent can "watch" (shots, frames, contact sheets, audio, transcript).

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, State};

use crate::error::{AppError, AppResult};
use crate::jobs::JobInfo;
use crate::media::{self, Loudness, MediaInfo, SheetCell};
use crate::state::AppState;
use crate::util;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PrepState {
    /// "none" | "running" | "done" | "error"
    pub status: String,
    pub error: Option<String>,
    pub updated_at: Option<String>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Focus {
    pub areas: Vec<String>,
    pub note: String,
    pub at: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LibraryItem {
    pub id: String,
    pub title: String,
    /// "file" | "url"
    pub source_kind: String,
    pub source: String,
    pub imported_at: String,
    /// Video file name inside the item folder.
    pub video: String,
    pub media: Option<MediaInfo>,
    pub tags: Vec<String>,
    pub notes: String,
    pub source_meta: Option<Value>,
    pub prep: PrepState,
    pub focus: Option<Focus>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryEntry {
    #[serde(flatten)]
    pub item: LibraryItem,
    pub dir: String,
    pub video_path: String,
    pub thumb: Option<String>,
    pub has_analysis: bool,
    pub has_suggestions: bool,
    pub has_learnings: bool,
    pub has_transcript: bool,
    pub has_manifest: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Segment {
    pub start: f64,
    pub end: f64,
    pub text: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Transcript {
    /// "subtitles" | "whisper"
    pub source: String,
    pub language: Option<String>,
    pub segments: Vec<Segment>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryPatch {
    pub title: Option<String>,
    pub tags: Option<Vec<String>>,
    pub notes: Option<String>,
    pub focus: Option<Focus>,
}

#[derive(Clone, Debug, Serialize)]
struct Shot {
    index: usize,
    start: f64,
    end: f64,
}

fn library_dir(root: &Path) -> PathBuf {
    root.join("library")
}

fn check_id(id: &str) -> AppResult<()> {
    if id.is_empty()
        || !id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(AppError::Invalid(format!("bad library id: {id}")));
    }
    Ok(())
}

fn item_dir(root: &Path, id: &str) -> AppResult<PathBuf> {
    check_id(id)?;
    Ok(library_dir(root).join(id))
}

fn load_item(dir: &Path) -> AppResult<LibraryItem> {
    util::read_json(&dir.join("item.json"))
}

fn save_item(dir: &Path, item: &LibraryItem) -> AppResult<()> {
    util::write_json(&dir.join("item.json"), item)
}

fn entry(root: &Path, item: LibraryItem) -> LibraryEntry {
    let dir = library_dir(root).join(&item.id);
    let thumb = dir.join("thumb.jpg");
    let rel_dir = format!("library/{}", item.id);
    LibraryEntry {
        video_path: format!("{rel_dir}/{}", item.video),
        thumb: thumb
            .is_file()
            .then(|| thumb.to_string_lossy().into_owned()),
        has_analysis: dir.join("analysis.md").is_file(),
        has_suggestions: dir.join("analysis.json").is_file(),
        has_learnings: dir.join("learnings.md").is_file(),
        has_transcript: dir.join("transcript.json").is_file(),
        has_manifest: dir.join("manifest.json").is_file(),
        dir: rel_dir,
        item,
    }
}

async fn finalize(state: &AppState, dir: &Path, item: &mut LibraryItem) -> AppResult<()> {
    let ffprobe = state.require_tool("ffprobe").await?;
    let ffmpeg = state.require_tool("ffmpeg").await?;
    let video = dir.join(&item.video);
    let info = media::probe(&ffprobe, &video).await?;
    let t = (info.duration * 0.15).min(1.5);
    if let Err(e) = media::thumbnail(&ffmpeg, &video, &dir.join("thumb.jpg"), t, 480).await {
        log::warn!("thumbnail failed for {}: {e}", item.id);
    }
    item.media = Some(info);
    save_item(dir, item)
}

fn new_item_dir(root: &Path, title: &str) -> AppResult<(String, PathBuf)> {
    let base = format!("{}-{}", util::today(), util::slugify(title));
    let dir = util::unique_path(&library_dir(root), &base, None);
    std::fs::create_dir_all(&dir)?;
    let id = dir
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or(base);
    Ok((id, dir))
}

/// Removes a new item folder when an import fails part-way, so no empty or half-filled
/// folder (which the library list cannot show) is left behind. Call `keep` on success.
struct ImportGuard<'a> {
    dir: &'a Path,
    keep: bool,
}

impl<'a> ImportGuard<'a> {
    fn new(dir: &'a Path) -> Self {
        Self { dir, keep: false }
    }

    fn keep(mut self) {
        self.keep = true;
    }
}

impl Drop for ImportGuard<'_> {
    fn drop(&mut self) {
        if !self.keep {
            let _ = std::fs::remove_dir_all(self.dir);
        }
    }
}

pub async fn import_file(state: &AppState, root: &Path, src: &Path) -> AppResult<LibraryEntry> {
    let ext = util::ext_of(src);
    if !util::is_video_ext(&ext) {
        return Err(AppError::Invalid(format!(
            "not a video file: {}",
            src.display()
        )));
    }
    if !src.is_file() {
        return Err(AppError::NotFound(src.display().to_string()));
    }
    let title = src
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "video".into());
    let (id, dir) = new_item_dir(root, &title)?;
    let guard = ImportGuard::new(&dir);
    let video = format!("source.{ext}");
    tokio::fs::copy(src, dir.join(&video)).await?;
    let mut item = LibraryItem {
        id,
        title,
        source_kind: "file".into(),
        source: src.to_string_lossy().into_owned(),
        imported_at: util::now_iso(),
        video,
        prep: PrepState {
            status: "none".into(),
            ..Default::default()
        },
        ..Default::default()
    };
    finalize(state, &dir, &mut item).await?;
    guard.keep();
    Ok(entry(root, item))
}

fn pick_meta(meta: &Value) -> Value {
    let keys = [
        ("title", "title"),
        ("uploader", "uploader"),
        ("uploader_id", "uploaderId"),
        ("channel", "channel"),
        ("description", "description"),
        ("duration", "duration"),
        ("view_count", "viewCount"),
        ("like_count", "likeCount"),
        ("comment_count", "commentCount"),
        ("repost_count", "repostCount"),
        ("upload_date", "uploadDate"),
        ("webpage_url", "webpageUrl"),
        ("track", "track"),
        ("artist", "artist"),
        ("tags", "tags"),
    ];
    let mut out = serde_json::Map::new();
    for (from, to) in keys {
        if let Some(v) = meta.get(from).filter(|v| !v.is_null()) {
            out.insert(to.into(), v.clone());
        }
    }
    Value::Object(out)
}

pub async fn import_url(state: &AppState, root: &Path, url: &str) -> AppResult<LibraryEntry> {
    let url = url.trim();
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err(AppError::Invalid("URL must start with http(s)://".into()));
    }
    let ytdlp = state.require_tool("ytdlp").await?;
    let ffmpeg = state.require_tool("ffmpeg").await?;

    let probe = util::command(&ytdlp)
        .args(["-J", "--no-playlist", "--no-warnings", url])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .output();
    let probe = tokio::time::timeout(Duration::from_secs(120), probe)
        .await
        .map_err(|_| AppError::other("yt-dlp timed out reading the link"))??;
    if !probe.status.success() {
        let err = String::from_utf8_lossy(&probe.stderr);
        return Err(AppError::other(format!("yt-dlp: {}", err.trim())));
    }
    let meta: Value = serde_json::from_slice(&probe.stdout)?;
    let title = meta["title"]
        .as_str()
        .filter(|t| !t.trim().is_empty())
        .or_else(|| meta["description"].as_str())
        .unwrap_or("video")
        .chars()
        .take(80)
        .collect::<String>();
    let (id, dir) = new_item_dir(root, &title)?;
    let guard = ImportGuard::new(&dir);
    let template = dir.join("source.%(ext)s");

    let download = util::command(&ytdlp)
        .args([
            "--no-playlist",
            "--no-warnings",
            "--no-progress",
            "-f",
            "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b",
            "--merge-output-format",
            "mp4",
            "--write-subs",
            "--write-auto-subs",
            "--sub-langs",
            "vi.*,vie.*,en.*,eng.*",
            "--sub-format",
            "srt/vtt/best",
            "--ffmpeg-location",
        ])
        .arg(&ffmpeg)
        .arg("-o")
        .arg(&template)
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .output();
    let download = tokio::time::timeout(Duration::from_secs(900), download)
        .await
        .map_err(|_| AppError::other("yt-dlp timed out downloading the video"))??;
    if !download.status.success() {
        let err = String::from_utf8_lossy(&download.stderr);
        return Err(AppError::other(format!("yt-dlp: {}", err.trim())));
    }

    let mut video = None;
    let mut subtitle = None;
    for e in std::fs::read_dir(&dir)?.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        let ext = util::ext_of(&e.path());
        if name.starts_with("source.") && util::is_video_ext(&ext) && video.is_none() {
            video = Some(name);
        } else if matches!(ext.as_str(), "srt" | "vtt") && subtitle.is_none() {
            subtitle = Some(e.path());
        }
    }
    let video = video.ok_or_else(|| AppError::other("yt-dlp did not produce a video file"))?;
    if let Some(sub) = subtitle {
        if let Ok(text) = std::fs::read_to_string(&sub) {
            let segments = parse_subtitles(&text);
            if !segments.is_empty() {
                let lang = sub
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .and_then(|n| n.split('.').nth(1).map(str::to_string));
                let t = Transcript {
                    source: "subtitles".into(),
                    language: lang,
                    segments,
                };
                util::write_json(&dir.join("transcript.json"), &t)?;
            }
        }
    }

    let mut item = LibraryItem {
        id,
        title,
        source_kind: "url".into(),
        source: url.to_string(),
        imported_at: util::now_iso(),
        video,
        source_meta: Some(pick_meta(&meta)),
        prep: PrepState {
            status: "none".into(),
            ..Default::default()
        },
        ..Default::default()
    };
    finalize(state, &dir, &mut item).await?;
    guard.keep();
    Ok(entry(root, item))
}

/// Parses SRT or WebVTT cues into transcript segments.
pub fn parse_subtitles(text: &str) -> Vec<Segment> {
    let time = regex::Regex::new(
        r"(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{3})\s*-->\s*(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{3})",
    )
    .expect("regex");
    let tags = regex::Regex::new(r"<[^>]+>").expect("regex");
    let secs = |h: Option<regex::Match<'_>>, m: &str, s: &str, ms: &str| -> f64 {
        let h: f64 = h.map(|x| x.as_str().parse().unwrap_or(0.0)).unwrap_or(0.0);
        h * 3600.0
            + m.parse::<f64>().unwrap_or(0.0) * 60.0
            + s.parse::<f64>().unwrap_or(0.0)
            + ms.parse::<f64>().unwrap_or(0.0) / 1000.0
    };
    let mut out: Vec<Segment> = Vec::new();
    let mut lines = text.lines().peekable();
    while let Some(line) = lines.next() {
        let Some(c) = time.captures(line) else {
            continue;
        };
        let start = secs(c.get(1), &c[2], &c[3], &c[4]);
        let end = secs(c.get(5), &c[6], &c[7], &c[8]);
        let mut body = Vec::new();
        while let Some(next) = lines.peek() {
            if next.trim().is_empty() {
                break;
            }
            body.push(tags.replace_all(next.trim(), "").to_string());
            lines.next();
        }
        let text = body
            .join(" ")
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        if text.is_empty() {
            continue;
        }
        if let Some(last) = out.last_mut() {
            if last.text == text {
                last.end = end;
                continue;
            }
        }
        out.push(Segment { start, end, text });
    }
    out
}

fn build_shots(cuts: &[f64], duration: f64) -> Vec<Shot> {
    let mut bounds = vec![0.0];
    for &c in cuts {
        if c > 0.2 && c < duration - 0.2 && c - bounds.last().copied().unwrap_or(0.0) >= 0.25 {
            bounds.push(c);
        }
    }
    bounds.push(duration.max(0.0));
    bounds
        .windows(2)
        .enumerate()
        .map(|(i, w)| Shot {
            index: i + 1,
            start: w[0],
            end: w[1],
        })
        .filter(|s| s.end > s.start)
        .collect()
}

/// Chooses frame times: dense in the 3-second hook, one per shot, extra samples in long
/// shots, and the ending (call to action). Returns (time, reason, shot index).
fn plan_frames(shots: &[Shot], duration: f64) -> Vec<(f64, &'static str, usize)> {
    let shot_at = |t: f64| {
        shots
            .iter()
            .find(|s| t >= s.start && t < s.end)
            .map(|s| s.index)
            .unwrap_or(1)
    };
    let mut v: Vec<(f64, &'static str)> = Vec::new();
    for t in [0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0] {
        if t < duration - 0.05 {
            v.push((t, "hook"));
        }
    }
    for s in shots {
        let len = s.end - s.start;
        v.push((s.start + (len * 0.2).min(0.3), "shot"));
        if len > 3.5 {
            let mut t = s.start + 3.0;
            while t < s.end - 0.5 {
                v.push((t, "sample"));
                t += 3.0;
            }
        }
    }
    if duration > 4.0 {
        v.push(((duration - 0.4).max(0.0), "end"));
    }
    v.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut kept: Vec<(f64, &'static str)> = Vec::new();
    for (t, reason) in v {
        match kept.last() {
            Some((last, _)) if t - last < 0.35 => continue,
            _ => kept.push((t, reason)),
        }
    }
    const MAX: usize = 72;
    if kept.len() > MAX {
        let (hook, rest): (Vec<_>, Vec<_>) = kept.into_iter().partition(|(_, r)| *r == "hook");
        let budget = MAX.saturating_sub(hook.len()).max(1);
        let step = rest.len() as f64 / budget as f64;
        let mut sampled: Vec<(f64, &'static str)> = (0..budget)
            .map(|i| rest[((i as f64) * step) as usize])
            .collect();
        sampled.extend(hook);
        sampled.sort_by(|a, b| a.0.total_cmp(&b.0));
        kept = sampled;
    }
    kept.into_iter().map(|(t, r)| (t, r, shot_at(t))).collect()
}

fn parse_whisper_json(v: &Value) -> Option<Transcript> {
    let items = v["transcription"].as_array()?;
    let segments: Vec<Segment> = items
        .iter()
        .filter_map(|s| {
            let text = s["text"].as_str()?.trim().to_string();
            if text.is_empty() {
                return None;
            }
            Some(Segment {
                start: s["offsets"]["from"].as_f64()? / 1000.0,
                end: s["offsets"]["to"].as_f64()? / 1000.0,
                text,
            })
        })
        .collect();
    Some(Transcript {
        source: "whisper".into(),
        language: v["result"]["language"].as_str().map(str::to_string),
        segments,
    })
}

async fn transcribe(
    state: &AppState,
    root: &Path,
    video: &Path,
    dir: &Path,
) -> AppResult<Option<Transcript>> {
    let Some(whisper) = state.tool_path("whisper").await else {
        return Ok(None);
    };
    let model = state.settings.read().whisper_model.clone();
    if model.trim().is_empty() || !Path::new(&model).is_file() {
        return Ok(None);
    }
    let ffmpeg = state.require_tool("ffmpeg").await?;
    let cache = root.join(".clipwright").join("cache").join("audio");
    let id = dir
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let wav = cache.join(format!("{id}.wav"));
    media::extract_wav(&ffmpeg, video, &wav).await?;
    let base = cache.join(format!("{id}.whisper"));
    let out = util::command(&whisper)
        .args(["-m", &model, "-l", "auto", "-oj", "-of"])
        .arg(&base)
        .arg("-f")
        .arg(&wav)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .output()
        .await?;
    if !out.status.success() {
        return Err(AppError::other(format!(
            "whisper failed: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        )));
    }
    let json_path = PathBuf::from(format!("{}.json", base.to_string_lossy()));
    let v: Value = util::read_json(&json_path)?;
    let _ = std::fs::remove_file(&wav);
    Ok(parse_whisper_json(&v))
}

async fn run_prepare(app: &AppHandle, root: &Path, id: &str, job: &str) -> AppResult<()> {
    let state = app.state::<AppState>();
    let jobs = &state.jobs;
    let dir = item_dir(root, id)?;
    let mut item = load_item(&dir)?;
    item.prep = PrepState {
        status: "running".into(),
        error: None,
        updated_at: Some(util::now_iso()),
    };
    save_item(&dir, &item)?;

    let ffmpeg = state.require_tool("ffmpeg").await?;
    let ffprobe = state.require_tool("ffprobe").await?;
    let video = dir.join(&item.video);

    jobs.update(app, job, "probe", 0.04, None);
    if item.media.is_none() {
        item.media = Some(media::probe(&ffprobe, &video).await?);
    }
    let info = item.media.clone().unwrap_or_default();
    let duration = info.duration.max(0.1);

    jobs.update(app, job, "scenes", 0.1, None);
    let cuts = media::detect_scenes(&ffmpeg, &video, 0.3)
        .await
        .unwrap_or_default();
    let shots = build_shots(&cuts, duration);

    let frames_dir = dir.join("frames");
    let _ = std::fs::remove_dir_all(&frames_dir);
    std::fs::create_dir_all(&frames_dir)?;
    let plan = plan_frames(&shots, duration);
    let mut frames = Vec::new();
    for (i, (t, reason, shot)) in plan.iter().enumerate() {
        let name = format!("f{:03}_{:07.2}s.jpg", i + 1, t);
        let bytes = media::frame_jpeg(&ffmpeg, &video, *t, 768).await?;
        std::fs::write(frames_dir.join(&name), bytes)?;
        frames.push(json!({
            "index": i + 1,
            "t": (t * 100.0).round() / 100.0,
            "label": util::fmt_time(*t),
            "reason": reason,
            "shot": shot,
            "file": format!("library/{id}/frames/{name}"),
        }));
        let progress = 0.15 + 0.55 * ((i + 1) as f32 / plan.len().max(1) as f32);
        jobs.update(
            app,
            job,
            "frames",
            progress,
            Some(format!("{}/{}", i + 1, plan.len())),
        );
    }

    jobs.update(app, job, "sheets", 0.74, None);
    let sheets_dir = dir.join("sheets");
    let _ = std::fs::remove_dir_all(&sheets_dir);
    let font = media::system_font();
    let mut sheets = Vec::new();
    for (n, chunk) in plan.chunks(16).enumerate() {
        let start = n * 16;
        let cells: Vec<SheetCell> = chunk
            .iter()
            .enumerate()
            .map(|(k, (t, _, _))| SheetCell {
                path: frames_dir.join(format!("f{:03}_{:07.2}s.jpg", start + k + 1, t)),
                label: format!("#{} {}", start + k + 1, util::fmt_time(*t)),
            })
            .collect();
        let name = format!("sheet-{:02}.jpg", n + 1);
        media::contact_sheet(&cells, 4, 200, &sheets_dir.join(&name), font.as_ref())?;
        sheets.push(json!({
            "file": format!("library/{id}/sheets/{name}"),
            "frames": (start + 1..=start + chunk.len()).collect::<Vec<_>>(),
        }));
    }

    jobs.update(app, job, "audio", 0.82, None);
    let loud: Option<Loudness> = if info.has_audio {
        media::loudness(&ffmpeg, &video).await.unwrap_or(None)
    } else {
        None
    };

    jobs.update(app, job, "transcript", 0.88, None);
    let transcript_path = dir.join("transcript.json");
    let mut transcript_note = Value::Null;
    if !transcript_path.is_file() && info.has_audio {
        match transcribe(&state, root, &video, &dir).await {
            Ok(Some(t)) => util::write_json(&transcript_path, &t)?,
            Ok(None) => transcript_note = json!("no whisper.cpp model configured"),
            Err(e) => transcript_note = json!(e.to_string()),
        }
    }
    let transcript: Option<Transcript> = util::read_json(&transcript_path).ok();

    jobs.update(app, job, "manifest", 0.95, None);
    let avg_shot = if shots.is_empty() {
        duration
    } else {
        duration / shots.len() as f64
    };
    let manifest = json!({
        "version": 1,
        "id": id,
        "title": item.title,
        "video": format!("library/{id}/{}", item.video),
        "media": info,
        "shotCount": shots.len(),
        "averageShotSeconds": (avg_shot * 100.0).round() / 100.0,
        "shots": shots.iter().map(|s| json!({
            "index": s.index,
            "start": (s.start * 100.0).round() / 100.0,
            "end": (s.end * 100.0).round() / 100.0,
            "duration": ((s.end - s.start) * 100.0).round() / 100.0,
        })).collect::<Vec<_>>(),
        "frames": frames,
        "sheets": sheets,
        "audio": { "hasAudio": info.has_audio, "loudness": loud },
        "transcript": match &transcript {
            Some(t) => json!({ "file": format!("library/{id}/transcript.json"), "source": t.source, "language": t.language, "segments": t.segments.len() }),
            None => json!({ "file": Value::Null, "note": transcript_note }),
        },
        "source": { "kind": item.source_kind, "value": item.source, "meta": item.source_meta },
        "preparedAt": util::now_iso(),
    });
    util::write_json(&dir.join("manifest.json"), &manifest)?;

    item.prep = PrepState {
        status: "done".into(),
        error: None,
        updated_at: Some(util::now_iso()),
    };
    save_item(&dir, &item)?;
    Ok(())
}

// ---------------------------------------------------------------- commands

#[tauri::command]
pub fn library_list(state: State<'_, AppState>) -> AppResult<Vec<LibraryEntry>> {
    let root = state.root()?;
    let mut out = Vec::new();
    let Ok(entries) = std::fs::read_dir(library_dir(&root)) else {
        return Ok(out);
    };
    for e in entries.flatten() {
        if let Ok(item) = load_item(&e.path()) {
            out.push(entry(&root, item));
        }
    }
    out.sort_by(|a, b| b.item.imported_at.cmp(&a.item.imported_at));
    Ok(out)
}

#[tauri::command]
pub fn library_get(state: State<'_, AppState>, id: String) -> AppResult<LibraryEntry> {
    let root = state.root()?;
    let item = load_item(&item_dir(&root, &id)?)?;
    Ok(entry(&root, item))
}

#[tauri::command]
pub async fn library_import_files(
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> AppResult<Vec<LibraryEntry>> {
    let root = state.root()?;
    let mut out = Vec::new();
    for p in paths {
        out.push(import_file(&state, &root, Path::new(&p)).await?);
    }
    Ok(out)
}

#[tauri::command]
pub async fn library_import_url(
    state: State<'_, AppState>,
    url: String,
) -> AppResult<LibraryEntry> {
    let root = state.root()?;
    import_url(&state, &root, &url).await
}

#[tauri::command]
pub fn library_update(
    state: State<'_, AppState>,
    id: String,
    patch: LibraryPatch,
) -> AppResult<LibraryEntry> {
    let root = state.root()?;
    let dir = item_dir(&root, &id)?;
    let mut item = load_item(&dir)?;
    if let Some(title) = patch.title {
        item.title = title.trim().to_string();
    }
    if let Some(tags) = patch.tags {
        item.tags = tags
            .into_iter()
            .map(|t| t.trim().to_string())
            .filter(|t| !t.is_empty())
            .collect();
    }
    if let Some(notes) = patch.notes {
        item.notes = notes;
    }
    if let Some(focus) = patch.focus {
        item.focus = Some(focus);
    }
    save_item(&dir, &item)?;
    Ok(entry(&root, item))
}

#[tauri::command]
pub fn library_delete(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let dir = item_dir(&state.root()?, &id)?;
    if dir.exists() {
        trash::delete(&dir)?;
    }
    Ok(())
}

#[tauri::command]
pub fn library_prepare(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> AppResult<JobInfo> {
    let root = state.root()?;
    item_dir(&root, &id)?;
    if let Some(job) = state.jobs.running_for("prepare", &id) {
        return Ok(job);
    }
    let job = state.jobs.start(&app, "prepare", &id);
    let job_id = job.id.clone();
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let result = run_prepare(&handle, &root, &id, &job_id).await;
        let state = handle.state::<AppState>();
        if let Err(e) = &result {
            if let Ok(dir) = item_dir(&root, &id) {
                if let Ok(mut item) = load_item(&dir) {
                    item.prep = PrepState {
                        status: "error".into(),
                        error: Some(e.to_string()),
                        updated_at: Some(util::now_iso()),
                    };
                    let _ = save_item(&dir, &item);
                }
            }
        }
        state
            .jobs
            .finish(&handle, &job_id, result.err().map(|e| e.to_string()));
    });
    Ok(job)
}

#[tauri::command]
pub fn library_manifest(state: State<'_, AppState>, id: String) -> AppResult<Option<Value>> {
    let path = item_dir(&state.root()?, &id)?.join("manifest.json");
    Ok(util::read_json(&path).ok())
}

#[tauri::command]
pub fn library_transcript(state: State<'_, AppState>, id: String) -> AppResult<Option<Transcript>> {
    let path = item_dir(&state.root()?, &id)?.join("transcript.json");
    Ok(util::read_json(&path).ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn subtitles_parse_srt_and_vtt() {
        let srt = "1\n00:00:01,000 --> 00:00:02,500\nXin <i>chào</i>\n\n2\n00:00:02,500 --> 00:00:04,000\nXin chào\n\n3\n00:00:04,000 --> 00:00:05,000\nmọi người\n";
        let s = parse_subtitles(srt);
        assert_eq!(s.len(), 2, "duplicate consecutive cues merge");
        assert_eq!(s[0].text, "Xin chào");
        assert_eq!(s[0].end, 4.0);
        let vtt = "WEBVTT\n\n00:01.200 --> 00:03.000 align:start\nhello\nworld\n";
        let v = parse_subtitles(vtt);
        assert_eq!(v[0].start, 1.2);
        assert_eq!(v[0].text, "hello world");
    }

    #[test]
    fn frame_plan_covers_hook_shots_and_end() {
        let shots = build_shots(&[1.1, 1.2, 4.0, 12.0], 20.0);
        assert_eq!(shots.len(), 4, "cuts closer than 0.25s collapse: {shots:?}");
        let plan = plan_frames(&shots, 20.0);
        assert!(plan.iter().any(|(t, r, _)| *t == 0.0 && *r == "hook"));
        assert!(plan.iter().any(|(_, r, _)| *r == "end"));
        assert!(plan.windows(2).all(|w| w[1].0 - w[0].0 >= 0.35));
        assert!(plan.len() <= 72);
    }

    #[test]
    fn import_guard_removes_folder_unless_kept() {
        let dir = tempfile::tempdir().unwrap();
        let item = dir.path().join("item");
        std::fs::create_dir_all(&item).unwrap();
        ImportGuard::new(&item).keep();
        assert!(item.is_dir());
        drop(ImportGuard::new(&item));
        assert!(!item.exists());
    }

    #[tokio::test]
    async fn missing_source_is_rejected_without_a_folder() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::create_dir_all(library_dir(root)).unwrap();
        let state = AppState::new(root.join("settings.json"), root.join("data"));
        let missing = root.join("nowhere").join("clip.mp4");
        let err = import_file(&state, root, &missing).await.unwrap_err();
        assert!(matches!(err, AppError::NotFound(_)), "{err}");
        assert_eq!(std::fs::read_dir(library_dir(root)).unwrap().count(), 0);
    }

    #[test]
    fn whisper_json_parses() {
        let v = json!({"result": {"language": "vi"}, "transcription": [
            {"offsets": {"from": 0, "to": 1500}, "text": " Xin chào"},
            {"offsets": {"from": 1500, "to": 2000}, "text": "  "}
        ]});
        let t = parse_whisper_json(&v).unwrap();
        assert_eq!(t.segments.len(), 1);
        assert_eq!(t.language.as_deref(), Some("vi"));
        assert_eq!(t.segments[0].end, 1.5);
    }
}
