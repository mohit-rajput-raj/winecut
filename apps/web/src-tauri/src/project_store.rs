use crate::media_server::{validate_media_file_path, MediaServerState};
use crate::storage_manager::{
    ensure_application_data_tree, now_millis, resolve_configured_root, stream_copy_verified,
    ManagedAppPaths,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, State};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeMediaImportResult {
    pub asset_id: String,
    pub name: String,
    pub original_path: String,
    pub managed_path: Option<String>,
    pub active_path: String,
    pub storage_mode: String,
    pub stream_url: String,
    pub thumbnail_path: Option<String>,
    pub thumbnail_stream_url: Option<String>,
    pub waveform_path: Option<String>,
    pub waveform_peaks: Option<Vec<f32>>,
    pub file_size_bytes: u64,
    pub last_modified_ms: u64,
    pub duration: f64,
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    pub has_audio: bool,
    pub audio_channels: u32,
    pub audio_sample_rate: u32,
    pub has_video: bool,
    pub pix_fmt: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VerifyAssetInput {
    pub asset_id: String,
    pub name: Option<String>,
    pub kind: Option<String>,
    pub original_path: Option<String>,
    pub managed_path: Option<String>,
    pub proxy_path: Option<String>,
    pub thumbnail_path: Option<String>,
    pub waveform_path: Option<String>,
    pub expected_size_bytes: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VerifiedAssetStatus {
    pub asset_id: String,
    pub resolved_path: Option<String>,
    pub stream_url: Option<String>,
    pub proxy_stream_url: Option<String>,
    pub thumbnail_stream_url: Option<String>,
    pub waveform_peaks: Option<Vec<f32>>,
    pub missing: bool,
    pub missing_reason: Option<String>,
    pub drive_disconnected: bool,
    pub file_size_bytes: u64,
    pub last_modified_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelinkMatch {
    pub asset_id: String,
    pub matched_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectBackupInfo {
    pub file_name: String,
    pub path: String,
    pub modified_ms: u64,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaveformDiskPayload {
    pub peaks: Vec<f32>,
    pub samples_per_sec: u32,
    pub duration: f64,
}

pub(crate) fn file_mtime_ms(path: &Path) -> (u64, u64) {
    match fs::metadata(path) {
        Ok(m) => {
            let size = m.len();
            let ms = m
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            (size, ms)
        }
        Err(_) => (0, 0),
    }
}

#[cfg(target_os = "windows")]
fn is_drive_disconnected(path: &Path) -> bool {
    let s = path.to_string_lossy();
    let bytes = s.as_bytes();
    if bytes.len() >= 2 && bytes[1] == b':' && bytes[0].is_ascii_alphabetic() {
        let drive_root = format!("{}:\\", (bytes[0] as char).to_ascii_uppercase());
        return !Path::new(&drive_root).exists();
    }
    false
}

#[cfg(not(target_os = "windows"))]
fn is_drive_disconnected(_path: &Path) -> bool {
    false
}

pub(crate) fn generate_thumbnail_on_disk(
    active_path: &Path,
    kind: &str,
    asset_id: &str,
    paths: &ManagedAppPaths,
    media_server: &MediaServerState,
) -> (Option<String>, Option<String>) {
    if kind == "audio" {
        return (None, None);
    }
    let thumb_path = PathBuf::from(&paths.thumbnails_dir).join(format!("{}.jpg", asset_id));
    if let Some(parent) = thumb_path.parent() {
        let _ = fs::create_dir_all(parent);
    }

    let mut cmd = crate::new_silent_command("ffmpeg");
    if kind == "video" {
        cmd.args([
            "-y",
            "-ss",
            "0.25",
            "-i",
            &active_path.to_string_lossy(),
            "-frames:v",
            "1",
            "-vf",
            "scale='min(360,iw)':-2",
            "-q:v",
            "4",
        ]);
    } else {
        cmd.args([
            "-y",
            "-i",
            &active_path.to_string_lossy(),
            "-frames:v",
            "1",
            "-vf",
            "scale='min(360,iw)':-2",
            "-q:v",
            "4",
        ]);
    }
    cmd.arg(thumb_path.to_string_lossy().as_ref())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    if let Ok(status) = cmd.status() {
        if status.success() && thumb_path.exists() {
            let thumb_key = format!("{}__thumb", asset_id);
            if let Ok(url) = media_server.register_asset(&thumb_key, &thumb_path) {
                return (Some(thumb_path.to_string_lossy().to_string()), Some(url));
            }
        }
    }

    if kind == "image" {
        if let Ok(url) = media_server.register_asset(&format!("{}__thumb", asset_id), active_path) {
            return (Some(active_path.to_string_lossy().to_string()), Some(url));
        }
    }

    (None, None)
}

pub(crate) fn extract_waveform_peaks_on_disk(
    active_path: &Path,
    asset_id: &str,
    has_audio: bool,
    duration: f64,
    paths: &ManagedAppPaths,
) -> (Option<String>, Option<Vec<f32>>) {
    if !has_audio {
        return (None, None);
    }
    let waveform_path = PathBuf::from(&paths.waveforms_dir).join(format!("{}.peaks.json", asset_id));
    if let Some(parent) = waveform_path.parent() {
        let _ = fs::create_dir_all(parent);
    }

    // Stream only 8 kHz mono f32le PCM from FFmpeg without decoding video frames into RAM
    let samples_per_sec = 50usize;
    let window_samples = 8000 / samples_per_sec; // 160 samples per peak bucket
    let mut cmd = crate::new_silent_command("ffmpeg");
    cmd.args([
        "-v",
        "error",
        "-vn",
        "-sn",
        "-dn",
        "-i",
        &active_path.to_string_lossy(),
        "-ac",
        "1",
        "-ar",
        "8000",
        "-f",
        "f32le",
        "pipe:1",
    ])
    .stdout(Stdio::piped())
    .stderr(Stdio::null());

    let Ok(mut child) = cmd.spawn() else {
        return (None, None);
    };
    let Some(mut stdout) = child.stdout.take() else {
        let _ = child.wait();
        return (None, None);
    };

    let mut peaks: Vec<f32> = Vec::with_capacity(((duration.max(1.0) * samples_per_sec as f64) as usize).min(200_000));
    let mut byte_buf = [0u8; 16384];
    let mut leftover = Vec::<u8>::with_capacity(4);
    let mut acc_max = 0.0f32;
    let mut in_window = 0usize;

    loop {
        match stdout.read(&mut byte_buf) {
            Ok(0) => break,
            Ok(n) => {
                let mut combined = Vec::with_capacity(leftover.len() + n);
                combined.extend_from_slice(&leftover);
                combined.extend_from_slice(&byte_buf[..n]);
                leftover.clear();

                let usable = combined.len() - (combined.len() % 4);
                for chunk in combined[..usable].chunks_exact(4) {
                    let s = f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]).abs();
                    if s.is_finite() && s > acc_max {
                        acc_max = s.min(1.0);
                    }
                    in_window += 1;
                    if in_window >= window_samples {
                        peaks.push(acc_max);
                        acc_max = 0.0;
                        in_window = 0;
                    }
                }
                if usable < combined.len() {
                    leftover.extend_from_slice(&combined[usable..]);
                }
            }
            Err(_) => break,
        }
    }
    if in_window > 0 {
        peaks.push(acc_max);
    }
    let _ = child.wait();

    if peaks.is_empty() {
        return (None, None);
    }

    let payload = WaveformDiskPayload {
        peaks: peaks.clone(),
        samples_per_sec: samples_per_sec as u32,
        duration,
    };
    if let Ok(json) = serde_json::to_string(&payload) {
        let _ = fs::write(&waveform_path, json.as_bytes());
        return (Some(waveform_path.to_string_lossy().to_string()), Some(peaks));
    }

    (None, Some(peaks))
}

#[tauri::command]
pub fn unregister_media_asset(
    media_server: State<'_, MediaServerState>,
    asset_id: String,
) {
    media_server.unregister_asset(&asset_id);
    media_server.unregister_asset(&format!("{}__proxy", asset_id));
    media_server.unregister_asset(&format!("{}__thumb", asset_id));
}

#[tauri::command]
pub async fn import_media_asset_native(
    app: AppHandle,
    media_server: State<'_, MediaServerState>,
    source_path: String,
    project_id: String,
    asset_id: String,
    kind: String,
    import_mode: Option<String>,
) -> Result<NativeMediaImportResult, String> {
    let mode = import_mode.unwrap_or_else(|| "referenced".to_string());
    let src = PathBuf::from(source_path.trim());
    let canon_src = validate_media_file_path(&src)?;

    let root = resolve_configured_root(&app)?;
    let paths = ensure_application_data_tree(&root)?;

    let server_ref = media_server.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let filename = canon_src
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("media.bin")
            .to_string();

        let (active_path, managed_path, final_mode) = match mode.as_str() {
            "copied" => {
                let target = PathBuf::from(&paths.media_dir)
                    .join(&project_id)
                    .join(format!("{}_{}", asset_id, filename));
                stream_copy_verified(&canon_src, &target)?;
                (
                    target.clone(),
                    Some(target.to_string_lossy().to_string()),
                    "copied".to_string(),
                )
            }
            "moved" => {
                let target = PathBuf::from(&paths.media_dir)
                    .join(&project_id)
                    .join(format!("{}_{}", asset_id, filename));
                stream_copy_verified(&canon_src, &target)?;
                if target != canon_src {
                    fs::remove_file(&canon_src).map_err(|e| {
                        format!(
                            "Copied media safely to {}, but failed removing source {}: {}",
                            target.display(),
                            canon_src.display(),
                            e
                        )
                    })?;
                }
                (
                    target.clone(),
                    Some(target.to_string_lossy().to_string()),
                    "moved".to_string(),
                )
            }
            _ => (canon_src.clone(), None, "referenced".to_string()),
        };

        let active_str = active_path.to_string_lossy().to_string();
        let (file_size_bytes, last_modified_ms) = file_mtime_ms(&active_path);

        let stream_url = server_ref.register_asset(&asset_id, &active_path)?;

        let mut duration = if kind == "image" { 5.0 } else { 0.0 };
        let mut width = 0u32;
        let mut height = 0u32;
        let mut fps = 30.0f64;
        let mut has_audio = kind == "audio";
        let mut has_video = kind == "video" || kind == "image";
        let mut audio_channels = 0u32;
        let mut audio_sample_rate = 0u32;
        let mut pix_fmt = None;

        if kind != "image" {
            if let Ok(probe) = crate::probe_media_streams_internal(&active_str) {
                duration = probe["duration"].as_f64().unwrap_or(0.0);
                width = probe["width"].as_u64().unwrap_or(0) as u32;
                height = probe["height"].as_u64().unwrap_or(0) as u32;
                fps = probe["fps"].as_f64().unwrap_or(30.0);
                has_audio = probe["has_audio"].as_bool().unwrap_or(kind == "audio");
                has_video = probe["has_video"].as_bool().unwrap_or(kind == "video");
                audio_channels = probe["audio_channels"].as_u64().unwrap_or(0) as u32;
                audio_sample_rate = probe["audio_sample_rate"].as_u64().unwrap_or(0) as u32;
                pix_fmt = probe["pix_fmt"].as_str().map(|s| s.to_string());
            }
        } else if let Ok(probe) = crate::probe_media_streams_internal(&active_str) {
            width = probe["width"].as_u64().unwrap_or(0) as u32;
            height = probe["height"].as_u64().unwrap_or(0) as u32;
        }

        let (thumbnail_path, thumbnail_stream_url) =
            generate_thumbnail_on_disk(&active_path, &kind, &asset_id, &paths, &server_ref);

        let (waveform_path, waveform_peaks) =
            extract_waveform_peaks_on_disk(&active_path, &asset_id, has_audio, duration, &paths);

        Ok(NativeMediaImportResult {
            asset_id,
            name: filename,
            original_path: canon_src.to_string_lossy().to_string(),
            managed_path,
            active_path: active_str,
            storage_mode: final_mode,
            stream_url,
            thumbnail_path,
            thumbnail_stream_url,
            waveform_path,
            waveform_peaks,
            file_size_bytes,
            last_modified_ms,
            duration,
            width,
            height,
            fps,
            has_audio,
            audio_channels,
            audio_sample_rate,
            has_video,
            pix_fmt,
        })
    })
    .await
    .map_err(|e| format!("Native media import thread failed: {}", e))?
}

fn load_waveform_peaks_from_disk(path_opt: Option<&str>, asset_id: &str, paths: &ManagedAppPaths) -> Option<Vec<f32>> {
    let candidate = path_opt
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(&paths.waveforms_dir).join(format!("{}.peaks.json", asset_id)));
    if !candidate.exists() {
        return None;
    }
    let raw = fs::read_to_string(&candidate).ok()?;
    let parsed: WaveformDiskPayload = serde_json::from_str(&raw).ok()?;
    Some(parsed.peaks)
}

#[tauri::command]
pub async fn verify_and_register_project_assets(
    app: AppHandle,
    media_server: State<'_, MediaServerState>,
    assets: Vec<VerifyAssetInput>,
) -> Result<Vec<VerifiedAssetStatus>, String> {
    let root = resolve_configured_root(&app)?;
    let paths = ensure_application_data_tree(&root)?;
    let server_ref = media_server.inner().clone();

    tauri::async_runtime::spawn_blocking(move || {
        let mut results = Vec::with_capacity(assets.len());
        for item in assets {
            let candidates: Vec<String> = [item.managed_path.clone(), item.original_path.clone()]
                .into_iter()
                .flatten()
                .filter(|s| !s.trim().is_empty())
                .collect();

            let mut resolved_opt: Option<PathBuf> = None;
            let mut drive_disc = false;
            for cand in &candidates {
                let p = Path::new(cand);
                if p.exists() && p.is_file() {
                    resolved_opt = Some(p.to_path_buf());
                    break;
                }
                if is_drive_disconnected(p) {
                    drive_disc = true;
                }
            }

            if let Some(resolved) = resolved_opt {
                match server_ref.register_asset(&item.asset_id, &resolved) {
                    Ok(stream_url) => {
                        let (size, mtime) = file_mtime_ms(&resolved);
                        let proxy_stream_url = item.proxy_path.as_deref().and_then(|pp| {
                            let p = Path::new(pp);
                            if p.exists() {
                                server_ref
                                    .register_asset(&format!("{}__proxy", item.asset_id), p)
                                    .ok()
                            } else {
                                None
                            }
                        });
                        let thumbnail_stream_url = item.thumbnail_path.as_deref().and_then(|tp| {
                            let p = Path::new(tp);
                            if p.exists() {
                                server_ref
                                    .register_asset(&format!("{}__thumb", item.asset_id), p)
                                    .ok()
                            } else {
                                None
                            }
                        });
                        let waveform_peaks = load_waveform_peaks_from_disk(
                            item.waveform_path.as_deref(),
                            &item.asset_id,
                            &paths,
                        );

                        results.push(VerifiedAssetStatus {
                            asset_id: item.asset_id,
                            resolved_path: Some(resolved.to_string_lossy().to_string()),
                            stream_url: Some(stream_url),
                            proxy_stream_url,
                            thumbnail_stream_url,
                            waveform_peaks,
                            missing: false,
                            missing_reason: None,
                            drive_disconnected: false,
                            file_size_bytes: size,
                            last_modified_ms: mtime,
                        });
                    }
                    Err(err) => {
                        results.push(VerifiedAssetStatus {
                            asset_id: item.asset_id,
                            resolved_path: None,
                            stream_url: None,
                            proxy_stream_url: None,
                            thumbnail_stream_url: None,
                            waveform_peaks: None,
                            missing: true,
                            missing_reason: Some(err),
                            drive_disconnected: false,
                            file_size_bytes: 0,
                            last_modified_ms: 0,
                        });
                    }
                }
            } else {
                let reason = if drive_disc {
                    "External drive or volume is disconnected".to_string()
                } else if candidates.is_empty() {
                    "No filesystem path saved for asset".to_string()
                } else {
                    format!("File not found at {}", candidates[0])
                };
                results.push(VerifiedAssetStatus {
                    asset_id: item.asset_id,
                    resolved_path: None,
                    stream_url: None,
                    proxy_stream_url: None,
                    thumbnail_stream_url: None,
                    waveform_peaks: None,
                    missing: true,
                    missing_reason: Some(reason),
                    drive_disconnected: drive_disc,
                    file_size_bytes: 0,
                    last_modified_ms: 0,
                });
            }
        }
        Ok(results)
    })
    .await
    .map_err(|e| format!("Verify assets thread error: {}", e))?
}

#[tauri::command]
pub async fn relink_missing_asset(
    app: AppHandle,
    media_server: State<'_, MediaServerState>,
    asset_id: String,
    kind: String,
    new_path: String,
) -> Result<NativeMediaImportResult, String> {
    let target = PathBuf::from(new_path.trim());
    let canon = validate_media_file_path(&target)?;
    let root = resolve_configured_root(&app)?;
    let paths = ensure_application_data_tree(&root)?;
    let server_ref = media_server.inner().clone();

    tauri::async_runtime::spawn_blocking(move || {
        let filename = canon
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("relinked_media")
            .to_string();
        let active_str = canon.to_string_lossy().to_string();
        let (file_size_bytes, last_modified_ms) = file_mtime_ms(&canon);
        let stream_url = server_ref.register_asset(&asset_id, &canon)?;

        let mut duration = if kind == "image" { 5.0 } else { 0.0 };
        let mut width = 0u32;
        let mut height = 0u32;
        let mut fps = 30.0f64;
        let mut has_audio = kind == "audio";
        let mut has_video = kind == "video" || kind == "image";
        let mut audio_channels = 0u32;
        let mut audio_sample_rate = 0u32;
        let mut pix_fmt = None;

        if let Ok(probe) = crate::probe_media_streams_internal(&active_str) {
            if kind != "image" {
                duration = probe["duration"].as_f64().unwrap_or(0.0);
                fps = probe["fps"].as_f64().unwrap_or(30.0);
                has_audio = probe["has_audio"].as_bool().unwrap_or(kind == "audio");
                has_video = probe["has_video"].as_bool().unwrap_or(kind == "video");
                audio_channels = probe["audio_channels"].as_u64().unwrap_or(0) as u32;
                audio_sample_rate = probe["audio_sample_rate"].as_u64().unwrap_or(0) as u32;
                pix_fmt = probe["pix_fmt"].as_str().map(|s| s.to_string());
            }
            width = probe["width"].as_u64().unwrap_or(0) as u32;
            height = probe["height"].as_u64().unwrap_or(0) as u32;
        }

        let (thumbnail_path, thumbnail_stream_url) =
            generate_thumbnail_on_disk(&canon, &kind, &asset_id, &paths, &server_ref);
        let (waveform_path, waveform_peaks) =
            extract_waveform_peaks_on_disk(&canon, &asset_id, has_audio, duration, &paths);

        Ok(NativeMediaImportResult {
            asset_id,
            name: filename,
            original_path: active_str.clone(),
            managed_path: None,
            active_path: active_str,
            storage_mode: "referenced".to_string(),
            stream_url,
            thumbnail_path,
            thumbnail_stream_url,
            waveform_path,
            waveform_peaks,
            file_size_bytes,
            last_modified_ms,
            duration,
            width,
            height,
            fps,
            has_audio,
            audio_channels,
            audio_sample_rate,
            has_video,
            pix_fmt,
        })
    })
    .await
    .map_err(|e| format!("Relink asset thread failed: {}", e))?
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MissingLookupInput {
    pub asset_id: String,
    pub file_name: String,
    pub expected_size_bytes: Option<u64>,
}

fn collect_files_depth_limited(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    if depth == 0 {
        return;
    }
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                collect_files_depth_limited(&p, depth - 1, out);
            } else if p.is_file() {
                out.push(p);
            }
        }
    }
}

#[tauri::command]
pub async fn scan_folder_for_relink(
    search_dir: String,
    missing_assets: Vec<MissingLookupInput>,
) -> Result<Vec<RelinkMatch>, String> {
    let root = PathBuf::from(search_dir.trim());
    if !root.is_dir() {
        return Err(format!("Selected search path is not a folder: {}", search_dir));
    }

    tauri::async_runtime::spawn_blocking(move || {
        let mut all_files = Vec::new();
        collect_files_depth_limited(&root, 6, &mut all_files);

        let mut matches = Vec::new();
        for missing in missing_assets {
            let target_lower = Path::new(&missing.file_name)
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or(&missing.file_name)
                .to_ascii_lowercase();

            // Prefer exact name + matching byte size; fallback to exact filename
            let mut fallback: Option<PathBuf> = None;
            let mut exact: Option<PathBuf> = None;
            for cand in &all_files {
                let Some(cand_name) = cand.file_name().and_then(|s| s.to_str()) else {
                    continue;
                };
                if cand_name.to_ascii_lowercase() == target_lower {
                    if let Some(exp_size) = missing.expected_size_bytes {
                        if let Ok(meta) = fs::metadata(cand) {
                            if meta.len() == exp_size {
                                exact = Some(cand.clone());
                                break;
                            }
                        }
                    }
                    if fallback.is_none() {
                        fallback = Some(cand.clone());
                    }
                }
            }
            if let Some(found) = exact.or(fallback) {
                matches.push(RelinkMatch {
                    asset_id: missing.asset_id,
                    matched_path: found.to_string_lossy().to_string(),
                });
            }
        }
        Ok(matches)
    })
    .await
    .map_err(|e| format!("Folder scan failed: {}", e))?
}

#[tauri::command]
pub async fn generate_proxy_media(
    app: AppHandle,
    media_server: State<'_, MediaServerState>,
    asset_id: String,
    source_path: String,
) -> Result<serde_json::Value, String> {
    let canon_src = validate_media_file_path(Path::new(&source_path))?;
    let root = resolve_configured_root(&app)?;
    let paths = ensure_application_data_tree(&root)?;
    let proxy_path = PathBuf::from(&paths.proxies_dir).join(format!("{}_proxy.mp4", asset_id));
    let server_ref = media_server.inner().clone();

    tauri::async_runtime::spawn_blocking(move || {
        let tmp_proxy = PathBuf::from(&paths.cache_dir).join(format!("{}_proxy.tmp.mp4", asset_id));
        let status = crate::new_silent_command("ffmpeg")
            .args([
                "-y",
                "-i",
                &canon_src.to_string_lossy(),
                "-vf",
                "scale='min(1280,iw)':-2",
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "23",
                "-g",
                "15",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-b:a",
                "128k",
                "-movflags",
                "+faststart",
                &tmp_proxy.to_string_lossy(),
            ])
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .output()
            .map_err(|e| format!("Failed launching FFmpeg proxy generator: {}", e))?;

        if !status.status.success() {
            let _ = fs::remove_file(&tmp_proxy);
            let err_txt = String::from_utf8_lossy(&status.stderr);
            return Err(format!("Proxy transcode failed: {}", err_txt));
        }

        if fs::rename(&tmp_proxy, &proxy_path).is_err() {
            stream_copy_verified(&tmp_proxy, &proxy_path)?;
            let _ = fs::remove_file(&tmp_proxy);
        }

        let proxy_url = server_ref.register_asset(&format!("{}__proxy", asset_id), &proxy_path)?;
        Ok(serde_json::json!({
            "proxyPath": proxy_path.to_string_lossy().to_string(),
            "proxyStreamUrl": proxy_url
        }))
    })
    .await
    .map_err(|e| format!("Proxy thread failed: {}", e))?
}

fn validate_safe_id(id: &str) -> Result<(), String> {
    if id.is_empty()
        || id.len() > 128
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err("Invalid project or asset identifier".to_string());
    }
    Ok(())
}

#[tauri::command]
pub fn save_project_json_native(
    app: AppHandle,
    project_id: String,
    json_content: String,
    create_backup: Option<bool>,
) -> Result<String, String> {
    validate_safe_id(&project_id)?;
    // Verify JSON parses cleanly before touching disk
    serde_json::from_str::<Value>(&json_content)
        .map_err(|e| format!("Invalid project JSON payload: {}", e))?;

    let root = resolve_configured_root(&app)?;
    let paths = ensure_application_data_tree(&root)?;

    let proj_path = PathBuf::from(&paths.projects_dir).join(format!("{}.json", project_id));
    let tmp_path = proj_path.with_extension("json.tmp");
    fs::write(&tmp_path, json_content.as_bytes())
        .map_err(|e| format!("Failed writing temp project {}: {}", tmp_path.display(), e))?;
    fs::rename(&tmp_path, &proj_path)
        .map_err(|e| format!("Failed saving project {}: {}", proj_path.display(), e))?;

    // Write rolling autosave recovery snapshot
    let autosave_path =
        PathBuf::from(&paths.backups_dir).join(format!("{}_autosave.json", project_id));
    let _ = fs::write(&autosave_path, json_content.as_bytes());

    if create_backup.unwrap_or(false) {
        let ts = now_millis();
        let backup_path =
            PathBuf::from(&paths.backups_dir).join(format!("{}_backup_{}.json", project_id, ts));
        let _ = fs::write(&backup_path, json_content.as_bytes());
    }

    Ok(proj_path.to_string_lossy().to_string())
}

#[tauri::command]
pub fn list_projects_native(app: AppHandle) -> Result<Vec<String>, String> {
    let root = resolve_configured_root(&app)?;
    let paths = ensure_application_data_tree(&root)?;
    let proj_dir = PathBuf::from(&paths.projects_dir);

    let mut out = Vec::new();
    let entries = fs::read_dir(&proj_dir)
        .map_err(|e| format!("Failed listing Projects folder: {}", e))?;
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_file() && p.extension().and_then(|s| s.to_str()) == Some("json") {
            if let Ok(raw) = fs::read_to_string(&p) {
                out.push(raw);
            }
        }
    }
    Ok(out)
}

#[tauri::command]
pub fn delete_project_native(
    app: AppHandle,
    project_id: String,
    delete_managed_copies: Option<bool>,
) -> Result<(), String> {
    validate_safe_id(&project_id)?;
    let root = resolve_configured_root(&app)?;
    let paths = ensure_application_data_tree(&root)?;

    let proj_path = PathBuf::from(&paths.projects_dir).join(format!("{}.json", project_id));
    if proj_path.exists() {
        fs::remove_file(&proj_path)
            .map_err(|e| format!("Failed deleting project file {}: {}", proj_path.display(), e))?;
    }

    if delete_managed_copies.unwrap_or(false) {
        let managed_dir = PathBuf::from(&paths.media_dir).join(&project_id);
        if managed_dir.exists() {
            let _ = fs::remove_dir_all(&managed_dir);
        }
    }
    Ok(())
}

#[tauri::command]
pub fn list_project_backups_native(
    app: AppHandle,
    project_id: String,
) -> Result<Vec<ProjectBackupInfo>, String> {
    validate_safe_id(&project_id)?;
    let root = resolve_configured_root(&app)?;
    let paths = ensure_application_data_tree(&root)?;
    let backups_dir = PathBuf::from(&paths.backups_dir);
    let prefix = format!("{}_", project_id);

    let mut backups = Vec::new();
    if let Ok(entries) = fs::read_dir(&backups_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if !p.is_file() {
                continue;
            }
            let Some(name) = p.file_name().and_then(|s| s.to_str()) else {
                continue;
            };
            if name.starts_with(&prefix) && name.ends_with(".json") {
                let (size_bytes, modified_ms) = file_mtime_ms(&p);
                backups.push(ProjectBackupInfo {
                    file_name: name.to_string(),
                    path: p.to_string_lossy().to_string(),
                    modified_ms,
                    size_bytes,
                });
            }
        }
    }
    backups.sort_by(|a, b| b.modified_ms.cmp(&a.modified_ms));
    Ok(backups)
}

#[tauri::command]
pub fn restore_project_backup_native(
    app: AppHandle,
    project_id: String,
    backup_file_name: String,
) -> Result<String, String> {
    validate_safe_id(&project_id)?;
    if backup_file_name.contains("..")
        || backup_file_name.contains('/')
        || backup_file_name.contains('\\')
    {
        return Err("Invalid backup filename".to_string());
    }
    let root = resolve_configured_root(&app)?;
    let paths = ensure_application_data_tree(&root)?;

    let backup_path = PathBuf::from(&paths.backups_dir).join(&backup_file_name);
    if !backup_path.is_file() {
        return Err(format!("Backup file not found: {}", backup_file_name));
    }
    let raw = fs::read_to_string(&backup_path)
        .map_err(|e| format!("Failed reading backup {}: {}", backup_file_name, e))?;
    serde_json::from_str::<Value>(&raw)
        .map_err(|e| format!("Backup file is corrupted JSON: {}", e))?;

    let proj_path = PathBuf::from(&paths.projects_dir).join(format!("{}.json", project_id));
    fs::write(&proj_path, raw.as_bytes())
        .map_err(|e| format!("Failed restoring project from backup: {}", e))?;
    Ok(raw)
}

#[tauri::command]
pub fn save_preset_native(
    app: AppHandle,
    preset_id: String,
    json_content: String,
) -> Result<String, String> {
    validate_safe_id(&preset_id)?;
    serde_json::from_str::<Value>(&json_content)
        .map_err(|e| format!("Invalid preset JSON: {}", e))?;
    let root = resolve_configured_root(&app)?;
    let paths = ensure_application_data_tree(&root)?;
    let dst = PathBuf::from(&paths.presets_dir).join(format!("{}.json", preset_id));
    fs::write(&dst, json_content.as_bytes())
        .map_err(|e| format!("Failed saving preset: {}", e))?;
    Ok(dst.to_string_lossy().to_string())
}

#[tauri::command]
pub fn save_binary_to_managed_subdir(
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<String, String> {
    let subdir = request
        .headers()
        .get("x-managed-subdir")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| "Missing x-managed-subdir header".to_string())?;
    if !matches!(subdir, "Cache" | "Thumbnails" | "Exports" | "Backups" | "Presets") {
        return Err(format!("Managed binary subdirectory not allowed: {}", subdir));
    }

    let hex_name = request
        .headers()
        .get("x-rel-path-hex")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| "Missing x-rel-path-hex header".to_string())?;
    let rel_path = crate::decode_hex_utf8(hex_name)?;
    if rel_path.contains("..") || Path::new(&rel_path).is_absolute() {
        return Err("Relative path cannot escape managed subdirectory".to_string());
    }

    let root = resolve_configured_root(&app)?;
    let _ = ensure_application_data_tree(&root)?;
    let target = root.join(subdir).join(&rel_path);
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed creating subdir parent: {}", e))?;
    }

    match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => {
            fs::write(&target, bytes)
                .map_err(|e| format!("Failed writing managed file {}: {}", target.display(), e))?;
            Ok(target.to_string_lossy().to_string())
        }
        tauri::ipc::InvokeBody::Json(_) => {
            Err("Expected raw binary request body".to_string())
        }
    }
}

#[tauri::command]
pub fn register_exported_preview_stream(
    app: AppHandle,
    media_server: State<'_, MediaServerState>,
    auth_dirs: State<'_, crate::storage_manager::AuthorizedDirectoriesState>,
    file_path: String,
) -> Result<String, String> {
    let target = Path::new(&file_path);
    if !target.exists() || !target.is_file() {
        return Err("Exported video file not found on disk.".to_string());
    }
    let root = resolve_configured_root(&app)?;
    let _ = ensure_application_data_tree(&root)?;
    let validated = crate::storage_manager::validate_authorized_path(&app, &auth_dirs, &file_path, false)?;
    let key = format!("export_preview_{}", now_millis());
    media_server.register_asset(&key, &validated)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_safe_identifiers_against_traversal() {
        assert!(validate_safe_id("proj_123-abc").is_ok());
        assert!(validate_safe_id("../secret").is_err());
        assert!(validate_safe_id("a/b").is_err());
        assert!(validate_safe_id("").is_err());
    }
}
