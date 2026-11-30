//! FFmpeg/FFprobe helpers: probing, frame extraction, scene cuts, loudness and contact sheets.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::OnceLock;

use ab_glyph::{Font, FontArc, GlyphId, PxScale, ScaleFont};
use base64::Engine;
use image::{imageops::FilterType, Rgb, RgbImage};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::State;
use tokio::sync::Semaphore;

use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::util;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MediaInfo {
    pub duration: f64,
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    pub video_codec: Option<String>,
    pub audio_codec: Option<String>,
    pub has_video: bool,
    pub has_audio: bool,
    pub bitrate: Option<u64>,
    pub size: u64,
    pub rotation: i32,
    pub format: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Loudness {
    /// Integrated loudness, LUFS
    pub integrated: f64,
    /// Loudness range, LU
    pub range: f64,
    /// True peak, dBFS
    pub true_peak: f64,
}

/// Limits concurrent ffmpeg processes spawned by thumbnails/frames.
fn ffmpeg_slots() -> &'static Semaphore {
    static SLOTS: OnceLock<Semaphore> = OnceLock::new();
    SLOTS.get_or_init(|| Semaphore::new(4))
}

fn stderr_tail(bytes: &[u8]) -> String {
    let text = String::from_utf8_lossy(bytes);
    let lines: Vec<&str> = text.lines().filter(|l| !l.trim().is_empty()).collect();
    lines[lines.len().saturating_sub(6)..].join("\n")
}

fn parse_rate(rate: &str) -> Option<f64> {
    let mut parts = rate.split('/');
    let num: f64 = parts.next()?.trim().parse().ok()?;
    let den: f64 = parts
        .next()
        .map(|d| d.trim().parse().unwrap_or(1.0))
        .unwrap_or(1.0);
    if den == 0.0 || num == 0.0 {
        None
    } else {
        Some(num / den)
    }
}

fn as_f64(v: &Value) -> Option<f64> {
    v.as_f64()
        .or_else(|| v.as_str().and_then(|s| s.parse().ok()))
}

pub fn parse_probe(v: &Value, size: u64) -> MediaInfo {
    let empty = Vec::new();
    let streams = v["streams"].as_array().unwrap_or(&empty);
    let video = streams.iter().find(|s| {
        s["codec_type"] == "video" && s["disposition"]["attached_pic"].as_i64().unwrap_or(0) == 0
    });
    let audio = streams.iter().find(|s| s["codec_type"] == "audio");
    let mut info = MediaInfo {
        size,
        ..Default::default()
    };
    info.format = v["format"]["format_name"]
        .as_str()
        .unwrap_or("")
        .to_string();
    info.bitrate = as_f64(&v["format"]["bit_rate"]).map(|b| b as u64);
    info.duration = as_f64(&v["format"]["duration"])
        .or_else(|| video.and_then(|s| as_f64(&s["duration"])))
        .unwrap_or(0.0);
    if let Some(s) = video {
        info.has_video = true;
        info.width = s["width"].as_u64().unwrap_or(0) as u32;
        info.height = s["height"].as_u64().unwrap_or(0) as u32;
        info.video_codec = s["codec_name"].as_str().map(str::to_string);
        info.fps = s["avg_frame_rate"]
            .as_str()
            .and_then(parse_rate)
            .or_else(|| s["r_frame_rate"].as_str().and_then(parse_rate))
            .unwrap_or(0.0);
        let mut rotation = s["side_data_list"]
            .as_array()
            .and_then(|list| list.iter().find_map(|d| as_f64(&d["rotation"])))
            .or_else(|| as_f64(&s["tags"]["rotate"]))
            .unwrap_or(0.0) as i32;
        rotation = rotation.rem_euclid(360);
        info.rotation = rotation;
        if rotation == 90 || rotation == 270 {
            std::mem::swap(&mut info.width, &mut info.height);
        }
    }
    if let Some(s) = audio {
        info.has_audio = true;
        info.audio_codec = s["codec_name"].as_str().map(str::to_string);
    }
    info
}

pub async fn probe(ffprobe: &Path, file: &Path) -> AppResult<MediaInfo> {
    let size = tokio::fs::metadata(file)
        .await
        .map(|m| m.len())
        .unwrap_or(0);
    let out = util::command(ffprobe)
        .args([
            "-v",
            "error",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
        ])
        .arg(file)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .output()
        .await?;
    if !out.status.success() {
        return Err(AppError::other(format!(
            "ffprobe failed: {}",
            stderr_tail(&out.stderr)
        )));
    }
    let v: Value = serde_json::from_slice(&out.stdout)?;
    Ok(parse_probe(&v, size))
}

/// Decodes one frame at `t` seconds as JPEG bytes, scaled to fit `max_dim`.
pub async fn frame_jpeg(ffmpeg: &Path, file: &Path, t: f64, max_dim: u32) -> AppResult<Vec<u8>> {
    let _slot = ffmpeg_slots()
        .acquire()
        .await
        .map_err(|e| AppError::other(e.to_string()))?;
    let vf = format!(
        "scale='min({max_dim},iw)':'min({max_dim},ih)':force_original_aspect_ratio=decrease"
    );
    let mut attempts = vec![t.max(0.0)];
    if t > 0.15 {
        attempts.push((t - 0.15).max(0.0)); // seeking exactly to the end yields no frame
    }
    let mut last_err = String::new();
    for at in attempts {
        let out = util::command(ffmpeg)
            .args([
                "-hide_banner",
                "-loglevel",
                "error",
                "-ss",
                &format!("{at:.3}"),
                "-i",
            ])
            .arg(file)
            .args([
                "-frames:v",
                "1",
                "-vf",
                &vf,
                "-q:v",
                "3",
                "-f",
                "image2pipe",
                "-c:v",
                "mjpeg",
                "pipe:1",
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .output()
            .await?;
        if out.status.success() && !out.stdout.is_empty() {
            return Ok(out.stdout);
        }
        last_err = stderr_tail(&out.stderr);
    }
    Err(AppError::other(format!(
        "could not extract frame: {last_err}"
    )))
}

pub async fn thumbnail(
    ffmpeg: &Path,
    file: &Path,
    out: &Path,
    t: f64,
    max_dim: u32,
) -> AppResult<()> {
    let bytes = frame_jpeg(ffmpeg, file, t, max_dim).await?;
    if let Some(parent) = out.parent() {
        tokio::fs::create_dir_all(parent).await?;
    }
    tokio::fs::write(out, bytes).await?;
    Ok(())
}

pub fn parse_scene_times(stderr: &str) -> Vec<f64> {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = RE.get_or_init(|| Regex::new(r"pts_time:\s*([0-9]+(?:\.[0-9]+)?)").expect("regex"));
    re.captures_iter(stderr)
        .filter_map(|c| c[1].parse::<f64>().ok())
        .collect()
}

/// Times (seconds) where the picture changes enough to count as a cut.
pub async fn detect_scenes(ffmpeg: &Path, file: &Path, threshold: f64) -> AppResult<Vec<f64>> {
    let vf = format!("scale=320:-2,select='gt(scene,{threshold})',showinfo");
    let out = util::command(ffmpeg)
        .args(["-hide_banner", "-nostats", "-i"])
        .arg(file)
        .args(["-an", "-sn", "-dn", "-vf", &vf, "-f", "null", "-"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .output()
        .await?;
    if !out.status.success() {
        return Err(AppError::other(format!(
            "scene detection failed: {}",
            stderr_tail(&out.stderr)
        )));
    }
    Ok(parse_scene_times(&String::from_utf8_lossy(&out.stderr)))
}

pub fn parse_loudness(stderr: &str) -> Option<Loudness> {
    let summary = &stderr[stderr.rfind("Summary:")?..];
    let grab = |pattern: &str| -> Option<f64> {
        Regex::new(pattern)
            .ok()?
            .captures(summary)?
            .get(1)?
            .as_str()
            .parse()
            .ok()
    };
    Some(Loudness {
        integrated: grab(r"I:\s+(-?[0-9.]+)\s+LUFS")?,
        range: grab(r"LRA:\s+(-?[0-9.]+)\s+LU").unwrap_or(0.0),
        true_peak: grab(r"Peak:\s+(-?[0-9.]+)\s+dBFS").unwrap_or(0.0),
    })
}

pub async fn loudness(ffmpeg: &Path, file: &Path) -> AppResult<Option<Loudness>> {
    let out = util::command(ffmpeg)
        .args(["-hide_banner", "-nostats", "-i"])
        .arg(file)
        .args(["-vn", "-af", "ebur128=peak=true", "-f", "null", "-"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .output()
        .await?;
    Ok(parse_loudness(&String::from_utf8_lossy(&out.stderr)))
}

pub async fn extract_wav(ffmpeg: &Path, file: &Path, out: &Path) -> AppResult<()> {
    if let Some(parent) = out.parent() {
        tokio::fs::create_dir_all(parent).await?;
    }
    let res = util::command(ffmpeg)
        .args(["-y", "-hide_banner", "-loglevel", "error", "-i"])
        .arg(file)
        .args(["-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le"])
        .arg(out)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .output()
        .await?;
    if !res.status.success() {
        return Err(AppError::other(format!(
            "audio extraction failed: {}",
            stderr_tail(&res.stderr)
        )));
    }
    Ok(())
}

// ------------------------------------------------------------ contact sheets

pub struct SheetCell {
    pub path: PathBuf,
    pub label: String,
}

pub fn system_font() -> Option<FontArc> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if cfg!(windows) {
        let fonts = std::env::var_os("WINDIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("C:\\Windows"))
            .join("Fonts");
        for f in ["segoeui.ttf", "arial.ttf", "tahoma.ttf", "verdana.ttf"] {
            candidates.push(fonts.join(f));
        }
    } else {
        for f in [
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/TTF/DejaVuSans.ttf",
            "/usr/share/fonts/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
            "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
            "/usr/share/fonts/noto/NotoSans-Regular.ttf",
            "/System/Library/Fonts/Supplemental/Arial.ttf",
        ] {
            candidates.push(PathBuf::from(f));
        }
    }
    candidates
        .into_iter()
        .filter_map(|p| std::fs::read(p).ok())
        .find_map(|bytes| FontArc::try_from_vec(bytes).ok())
}

fn fill_rect(img: &mut RgbImage, x: u32, y: u32, w: u32, h: u32, color: Rgb<u8>) {
    for yy in y..(y + h).min(img.height()) {
        for xx in x..(x + w).min(img.width()) {
            img.put_pixel(xx, yy, color);
        }
    }
}

fn draw_text(
    img: &mut RgbImage,
    font: &FontArc,
    px: f32,
    x: u32,
    y: u32,
    text: &str,
    color: Rgb<u8>,
) {
    let scale = PxScale::from(px);
    let scaled = font.as_scaled(scale);
    let baseline = y as f32 + scaled.ascent();
    let mut caret = x as f32;
    let mut prev: Option<GlyphId> = None;
    for ch in text.chars() {
        let id = font.glyph_id(ch);
        if let Some(p) = prev {
            caret += scaled.kern(p, id);
        }
        let glyph = id.with_scale_and_position(scale, ab_glyph::point(caret, baseline));
        caret += scaled.h_advance(id);
        prev = Some(id);
        let Some(outlined) = font.outline_glyph(glyph) else {
            continue;
        };
        let bounds = outlined.px_bounds();
        outlined.draw(|gx, gy, coverage| {
            let px = bounds.min.x as i64 + gx as i64;
            let py = bounds.min.y as i64 + gy as i64;
            if px < 0 || py < 0 || px >= img.width() as i64 || py >= img.height() as i64 {
                return;
            }
            let pixel = img.get_pixel_mut(px as u32, py as u32);
            for c in 0..3 {
                let base = pixel.0[c] as f32;
                pixel.0[c] = (base * (1.0 - coverage) + color.0[c] as f32 * coverage).round() as u8;
            }
        });
    }
}

/// Lays frames out in a labelled grid and saves it as JPEG.
pub fn contact_sheet(
    cells: &[SheetCell],
    cols: u32,
    cell_w: u32,
    out: &Path,
    font: Option<&FontArc>,
) -> AppResult<()> {
    let images: Vec<RgbImage> = cells
        .iter()
        .map(|c| image::open(&c.path).map(|i| i.to_rgb8()))
        .collect::<Result<_, _>>()?;
    let first = images
        .first()
        .ok_or_else(|| AppError::Invalid("no frames for contact sheet".into()))?;
    let cols = cols.max(1).min(images.len() as u32);
    let cell_h = ((cell_w as f64) * first.height() as f64 / first.width().max(1) as f64)
        .round()
        .max(16.0) as u32;
    let (label_h, gap) = (26u32, 6u32);
    let rows = (images.len() as u32).div_ceil(cols);
    let width = cols * cell_w + (cols + 1) * gap;
    let height = rows * (cell_h + label_h) + (rows + 1) * gap;
    let mut canvas = RgbImage::from_pixel(width, height, Rgb([17, 17, 20]));
    for (i, (img, cell)) in images.iter().zip(cells).enumerate() {
        let col = i as u32 % cols;
        let row = i as u32 / cols;
        let x = gap + col * (cell_w + gap);
        let y = gap + row * (cell_h + label_h + gap);
        let ratio = (cell_w as f64 / img.width() as f64).min(cell_h as f64 / img.height() as f64);
        let fit_w = ((img.width() as f64) * ratio).round().max(1.0) as u32;
        let fit_h = ((img.height() as f64) * ratio).round().max(1.0) as u32;
        let resized = image::imageops::resize(img, fit_w, fit_h, FilterType::Triangle);
        image::imageops::overlay(
            &mut canvas,
            &resized,
            (x + (cell_w - fit_w) / 2) as i64,
            (y + (cell_h - fit_h) / 2) as i64,
        );
        fill_rect(
            &mut canvas,
            x,
            y + cell_h,
            cell_w,
            label_h,
            Rgb([38, 38, 46]),
        );
        if let Some(font) = font {
            draw_text(
                &mut canvas,
                font,
                16.0,
                x + 8,
                y + cell_h + 4,
                &cell.label,
                Rgb([240, 240, 245]),
            );
        }
    }
    if let Some(parent) = out.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let file = std::fs::File::create(out)?;
    let mut writer = std::io::BufWriter::new(file);
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut writer, 86).encode_image(&canvas)?;
    Ok(())
}

// ---------------------------------------------------------------- commands

#[tauri::command]
pub async fn media_probe(state: State<'_, AppState>, path: String) -> AppResult<MediaInfo> {
    let abs = util::resolve(&state.root()?, &path)?;
    let ffprobe = state.require_tool("ffprobe").await?;
    probe(&ffprobe, &abs).await
}

/// A frame as base64 JPEG, used for annotated review snapshots.
#[tauri::command]
pub async fn media_frame(
    state: State<'_, AppState>,
    path: String,
    time: f64,
    max_dim: Option<u32>,
) -> AppResult<String> {
    let abs = util::resolve(&state.root()?, &path)?;
    let ffmpeg = state.require_tool("ffmpeg").await?;
    let bytes = frame_jpeg(
        &ffmpeg,
        &abs,
        time,
        max_dim.unwrap_or(1280).clamp(160, 2048),
    )
    .await?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

/// Cached thumbnail for a video (absolute path), regenerated when the file changes.
#[tauri::command]
pub async fn media_thumb(state: State<'_, AppState>, path: String) -> AppResult<Option<String>> {
    let root = state.root()?;
    let abs = util::resolve(&root, &path)?;
    let meta = tokio::fs::metadata(&abs)
        .await
        .map_err(|_| AppError::NotFound(path.clone()))?;
    let ext = util::ext_of(&abs);
    if util::is_image_ext(&ext) {
        return Ok(Some(abs.to_string_lossy().into_owned()));
    }
    if !util::is_video_ext(&ext) {
        return Ok(None);
    }
    let modified = meta
        .modified()
        .ok()
        .and_then(|m| m.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let key = util::fnv1a(&format!("{path}|{}|{modified}", meta.len()));
    let out = root
        .join(".clipwright")
        .join("cache")
        .join("thumbs")
        .join(format!("{key}.jpg"));
    if !out.exists() {
        let ffmpeg = state.require_tool("ffmpeg").await?;
        if thumbnail(&ffmpeg, &abs, &out, 0.8, 360).await.is_err() {
            thumbnail(&ffmpeg, &abs, &out, 0.0, 360).await?;
        }
    }
    Ok(Some(out.to_string_lossy().into_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_probe_with_rotation() {
        let v: Value = serde_json::json!({
            "streams": [
                {"codec_type": "video", "codec_name": "h264", "width": 1920, "height": 1080,
                 "avg_frame_rate": "30000/1001", "side_data_list": [{"rotation": -90}]},
                {"codec_type": "audio", "codec_name": "aac"}
            ],
            "format": {"duration": "12.5", "bit_rate": "4000000", "format_name": "mov,mp4"}
        });
        let info = parse_probe(&v, 10);
        assert_eq!((info.width, info.height), (1080, 1920));
        assert_eq!(info.rotation, 270);
        assert!((info.fps - 29.97).abs() < 0.01);
        assert!(info.has_audio && info.has_video);
        assert_eq!(info.duration, 12.5);
    }

    #[test]
    fn parses_scene_and_loudness_output() {
        let log = "[Parsed_showinfo_2 @ 0x1] n:   0 pts:  12 pts_time:1.234 duration\n[Parsed_showinfo_2 @ 0x1] n:   1 pts:  99 pts_time:4.5 x";
        assert_eq!(parse_scene_times(log), vec![1.234, 4.5]);
        let summary = "...\n[Parsed_ebur128_0 @ 0x1] Summary:\n\n  Integrated loudness:\n    I:         -14.2 LUFS\n    Threshold: -24.6 LUFS\n\n  Loudness range:\n    LRA:         6.3 LU\n\n  True peak:\n    Peak:       -0.8 dBFS\n";
        let l = parse_loudness(summary).unwrap();
        assert_eq!(l.integrated, -14.2);
        assert_eq!(l.range, 6.3);
        assert_eq!(l.true_peak, -0.8);
    }
}
