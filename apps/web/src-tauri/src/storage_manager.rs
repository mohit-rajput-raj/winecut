use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;
use std::fs;
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::{DialogExt, FilePath};

pub struct AuthorizedDirectoriesState {
    dirs: Mutex<HashSet<PathBuf>>,
}

impl Default for AuthorizedDirectoriesState {
    fn default() -> Self {
        Self {
            dirs: Mutex::new(HashSet::new()),
        }
    }
}

impl AuthorizedDirectoriesState {
    pub fn allow_dir(&self, dir: &Path) {
        let canon = fs::canonicalize(dir).unwrap_or_else(|_| dir.to_path_buf());
        if let Ok(mut guard) = self.dirs.lock() {
            guard.insert(canon);
        }
    }

    pub fn is_allowed(&self, candidate: &Path) -> bool {
        let Ok(guard) = self.dirs.lock() else {
            return false;
        };
        guard.iter().any(|allowed| path_is_inside_or_equal(candidate, allowed))
    }
}

pub const APPLICATION_DATA_SUBDIRS: [&str; 10] = [
    "Projects",
    "Media",
    "Proxies",
    "Thumbnails",
    "Waveforms",
    "Cache",
    "Exports",
    "Presets",
    "Plugins",
    "Backups",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagedAppPaths {
    pub data_root: String,
    pub projects_dir: String,
    pub media_dir: String,
    pub stock_media_dir: String,
    pub proxies_dir: String,
    pub thumbnails_dir: String,
    pub waveforms_dir: String,
    pub cache_dir: String,
    pub exports_dir: String,
    pub presets_dir: String,
    pub plugins_dir: String,
    pub backups_dir: String,
}

impl ManagedAppPaths {
    pub fn from_root(root: &Path) -> Self {
        Self::from_root_with_overrides(root, None)
    }

    pub fn from_root_with_overrides(root: &Path, stock_override: Option<&str>) -> Self {
        let default_stock = root.join("Media").join("Stock").to_string_lossy().to_string();
        let stock_media_dir = stock_override
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or(default_stock);
        Self {
            data_root: root.to_string_lossy().to_string(),
            projects_dir: root.join("Projects").to_string_lossy().to_string(),
            media_dir: root.join("Media").to_string_lossy().to_string(),
            stock_media_dir,
            proxies_dir: root.join("Proxies").to_string_lossy().to_string(),
            thumbnails_dir: root.join("Thumbnails").to_string_lossy().to_string(),
            waveforms_dir: root.join("Waveforms").to_string_lossy().to_string(),
            cache_dir: root.join("Cache").to_string_lossy().to_string(),
            exports_dir: root.join("Exports").to_string_lossy().to_string(),
            presets_dir: root.join("Presets").to_string_lossy().to_string(),
            plugins_dir: root.join("Plugins").to_string_lossy().to_string(),
            backups_dir: root.join("Backups").to_string_lossy().to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BootstrapConfig {
    pub version: u32,
    pub setup_completed: bool,
    pub data_root: Option<String>,
    #[serde(default)]
    pub export_root: Option<String>,
    #[serde(default)]
    pub stock_media_root: Option<String>,
    pub updated_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectoryHealth {
    pub path: String,
    pub exists: bool,
    pub drive_missing: bool,
    pub writable: bool,
    pub free_bytes: u64,
    pub total_bytes: u64,
    pub used_bytes: u64,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageBootstrapStatus {
    pub setup_completed: bool,
    pub storage_unavailable: bool,
    pub unavailable_reason: Option<String>,
    pub data_root: Option<String>,
    pub suggested_root: String,
    pub paths: Option<ManagedAppPaths>,
    pub health: DirectoryHealth,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageMigrationResult {
    pub new_root: String,
    pub paths: ManagedAppPaths,
    pub copied_files: u64,
    pub copied_bytes: u64,
    pub updated_projects: u64,
    pub source_cleaned: bool,
}

pub fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn bootstrap_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve OS app data directory: {}", e))?;
    Ok(dir.join("bootstrap.json"))
}

pub fn read_bootstrap_config(app: &AppHandle) -> Result<Option<BootstrapConfig>, String> {
    let path = bootstrap_file_path(app)?;
    if !path.exists() {
        return Ok(None);
    }
    let raw = fs::read_to_string(&path)
        .map_err(|e| format!("Failed to read bootstrap config {}: {}", path.display(), e))?;
    let parsed: BootstrapConfig = serde_json::from_str(&raw)
        .map_err(|e| format!("Corrupt bootstrap config {}: {}", path.display(), e))?;
    Ok(Some(parsed))
}

pub fn write_bootstrap_config(app: &AppHandle, config: &BootstrapConfig) -> Result<(), String> {
    let path = bootstrap_file_path(app)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create app config dir: {}", e))?;
    }
    let json = serde_json::to_string_pretty(config)
        .map_err(|e| format!("Failed to serialize bootstrap config: {}", e))?;
    let tmp_path = path.with_extension("json.tmp");
    fs::write(&tmp_path, json.as_bytes())
        .map_err(|e| format!("Failed to write temporary bootstrap file: {}", e))?;
    fs::rename(&tmp_path, &path)
        .map_err(|e| format!("Failed to save bootstrap config: {}", e))?;
    Ok(())
}

fn path_has_parent_traversal(path: &Path) -> bool {
    path.components()
        .any(|c| matches!(c, Component::ParentDir))
}

fn path_is_inside_or_equal(candidate: &Path, root: &Path) -> bool {
    let check_path = if candidate.exists() {
        fs::canonicalize(candidate).unwrap_or_else(|_| candidate.to_path_buf())
    } else if let Some(parent) = find_nearest_existing_ancestor(candidate) {
        let canon_parent = fs::canonicalize(&parent).unwrap_or(parent);
        if let Ok(rel) = candidate.strip_prefix(find_nearest_existing_ancestor(candidate).unwrap_or_else(|| candidate.to_path_buf())) {
            canon_parent.join(rel)
        } else {
            candidate.to_path_buf()
        }
    } else {
        candidate.to_path_buf()
    };

    let canon_root = if root.exists() {
        fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf())
    } else {
        root.to_path_buf()
    };

    #[cfg(target_os = "windows")]
    {
        let a = check_path.to_string_lossy().replace('/', "\\").to_ascii_lowercase();
        let b = canon_root
            .to_string_lossy()
            .replace('/', "\\")
            .trim_end_matches('\\')
            .to_ascii_lowercase();
        a == b || a.starts_with(&(b + "\\"))
    }
    #[cfg(not(target_os = "windows"))]
    {
        check_path.starts_with(&canon_root)
    }
}

pub fn validate_authorized_path(
    app: &AppHandle,
    auth_state: &AuthorizedDirectoriesState,
    raw_path: &str,
    allow_system_temp: bool,
) -> Result<PathBuf, String> {
    let trimmed = raw_path.trim();
    if trimmed.is_empty() {
        return Err("Target filesystem path cannot be empty".to_string());
    }
    let candidate = PathBuf::from(trimmed);
    if path_has_parent_traversal(&candidate) {
        return Err("Path traversal ('..') is not permitted".to_string());
    }

    if let Some(cfg) = read_bootstrap_config(app)? {
        if let Some(ref root) = cfg.data_root {
            if path_is_inside_or_equal(&candidate, Path::new(root)) {
                return Ok(candidate);
            }
        }
        if let Some(ref exp) = cfg.export_root {
            if path_is_inside_or_equal(&candidate, Path::new(exp)) {
                return Ok(candidate);
            }
        }
        if let Some(ref stk) = cfg.stock_media_root {
            if path_is_inside_or_equal(&candidate, Path::new(stk)) {
                return Ok(candidate);
            }
        }
    }

    if auth_state.is_allowed(&candidate) {
        return Ok(candidate);
    }

    if allow_system_temp {
        let tmp = std::env::temp_dir();
        if path_is_inside_or_equal(&candidate, &tmp) {
            return Ok(candidate);
        }
    }

    Err(format!(
        "Access denied outside authorized ApplicationData or selected export directory: {}",
        trimmed
    ))
}

pub fn resolve_configured_root(app: &AppHandle) -> Result<PathBuf, String> {
    let cfg = read_bootstrap_config(app)?
        .ok_or_else(|| "Initial storage setup has not been completed yet.".to_string())?;
    let root_str = cfg
        .data_root
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| "Application storage directory is not configured.".to_string())?;
    let root = PathBuf::from(&root_str);
    let health = inspect_directory_health_internal(&root);
    if health.drive_missing {
        return Err(health
            .error
            .unwrap_or_else(|| format!("Storage drive unavailable for {}", root.display())));
    }
    if !health.writable {
        return Err(health
            .error
            .unwrap_or_else(|| format!("Storage folder is not writable: {}", root.display())));
    }
    Ok(root)
}

pub fn resolve_stock_media_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let root = resolve_configured_root(app)?;
    if let Ok(Some(cfg)) = read_bootstrap_config(app) {
        if let Some(ref custom) = cfg.stock_media_root {
            let trimmed = custom.trim();
            if !trimmed.is_empty() {
                let p = PathBuf::from(trimmed);
                let health = inspect_directory_health_internal(&p);
                if health.drive_missing {
                    return Err(health
                        .error
                        .unwrap_or_else(|| format!("Stock media drive unavailable for {}", p.display())));
                }
                if !health.writable {
                    return Err(health
                        .error
                        .unwrap_or_else(|| format!("Stock media folder not writable: {}", p.display())));
                }
                fs::create_dir_all(&p)
                    .map_err(|e| format!("Failed creating stock media dir {}: {}", p.display(), e))?;
                return Ok(p);
            }
        }
    }
    let default_dir = root.join("Media").join("Stock");
    fs::create_dir_all(&default_dir)
        .map_err(|e| format!("Failed creating stock media dir {}: {}", default_dir.display(), e))?;
    Ok(default_dir)
}

pub fn default_suggested_root() -> String {
    #[cfg(target_os = "windows")]
    {
        if let Ok(docs) = std::env::var("USERPROFILE") {
            return PathBuf::from(docs)
                .join("Documents")
                .join("Winecut")
                .join("ApplicationData")
                .to_string_lossy()
                .to_string();
        }
        return "C:\\Winecut\\ApplicationData".to_string();
    }
    #[cfg(target_os = "macos")]
    {
        let home = std::env::var("HOME").unwrap_or_else(|_| "/tmp".to_string());
        return PathBuf::from(home)
            .join("Movies")
            .join("Winecut")
            .join("ApplicationData")
            .to_string_lossy()
            .to_string();
    }
    #[cfg(target_os = "linux")]
    {
        let home = std::env::var("HOME").unwrap_or_else(|_| "/tmp".to_string());
        return PathBuf::from(home)
            .join("Videos")
            .join("Winecut")
            .join("ApplicationData")
            .to_string_lossy()
            .to_string();
    }
}

#[cfg(target_os = "windows")]
fn check_windows_drive_exists(path: &Path) -> Option<String> {
    let s = path.to_string_lossy();
    let bytes = s.as_bytes();
    if bytes.len() >= 2 && bytes[1] == b':' && bytes[0].is_ascii_alphabetic() {
        let drive_root = format!("{}:\\", (bytes[0] as char).to_ascii_uppercase());
        if !Path::new(&drive_root).exists() {
            return Some(drive_root);
        }
    }
    None
}

#[cfg(target_os = "windows")]
fn query_disk_space(path: &Path) -> Option<(u64, u64)> {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "kernel32")]
    extern "system" {
        fn GetDiskFreeSpaceExW(
            lp_directory_name: *const u16,
            lp_free_bytes_available_to_caller: *mut u64,
            lp_total_number_of_bytes: *mut u64,
            lp_total_number_of_free_bytes: *mut u64,
        ) -> i32;
    }

    let wide: Vec<u16> = path
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let mut free_avail = 0u64;
    let mut total = 0u64;
    let mut total_free = 0u64;
    let ok = unsafe {
        GetDiskFreeSpaceExW(
            wide.as_ptr(),
            &mut free_avail,
            &mut total,
            &mut total_free,
        )
    };
    if ok != 0 {
        Some((free_avail, total))
    } else {
        None
    }
}

#[cfg(not(target_os = "windows"))]
fn query_disk_space(path: &Path) -> Option<(u64, u64)> {
    let out = std::process::Command::new("df")
        .arg("-Pk")
        .arg(path)
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let data_line = text.lines().nth(1)?;
    let cols: Vec<&str> = data_line.split_whitespace().collect();
    if cols.len() >= 4 {
        let total_kb = cols[1].parse::<u64>().ok()?;
        let avail_kb = cols[3].parse::<u64>().ok()?;
        return Some((avail_kb * 1024, total_kb * 1024));
    }
    None
}

pub fn dir_stats_recursive(path: &Path) -> (u64, u64) {
    let mut total_bytes = 0u64;
    let mut total_files = 0u64;
    if let Ok(entries) = fs::read_dir(path) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                let (b, f) = dir_stats_recursive(&p);
                total_bytes += b;
                total_files += f;
            } else if let Ok(meta) = p.metadata() {
                total_bytes += meta.len();
                total_files += 1;
            }
        }
    }
    (total_bytes, total_files)
}

fn find_nearest_existing_ancestor(path: &Path) -> Option<PathBuf> {
    let mut cur = Some(path);
    while let Some(p) = cur {
        if p.exists() {
            return Some(p.to_path_buf());
        }
        cur = p.parent();
    }
    None
}

fn test_write_permission(dir: &Path) -> Result<(), String> {
    let probe = dir.join(format!(
        ".winecut_write_probe_{}_{}.tmp",
        std::process::id(),
        now_millis()
    ));
    let mut f = fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&probe)
        .map_err(|e| format!("Permission error writing to {}: {}", dir.display(), e))?;
    f.write_all(b"ok")
        .map_err(|e| format!("Write failed in {}: {}", dir.display(), e))?;
    drop(f);
    let _ = fs::remove_file(&probe);
    Ok(())
}

pub fn inspect_directory_health_internal(target: &Path) -> DirectoryHealth {
    let path_str = target.to_string_lossy().to_string();

    #[cfg(target_os = "windows")]
    if let Some(missing_drive) = check_windows_drive_exists(target) {
        return DirectoryHealth {
            path: path_str,
            exists: false,
            drive_missing: true,
            writable: false,
            free_bytes: 0,
            total_bytes: 0,
            used_bytes: 0,
            error: Some(format!(
                "Drive {} is disconnected or missing. Reconnect the drive or choose another storage folder.",
                missing_drive
            )),
        };
    }

    let exists = target.exists();
    let probe_target = if exists {
        Some(target.to_path_buf())
    } else {
        find_nearest_existing_ancestor(target)
    };

    let Some(existing_dir) = probe_target else {
        return DirectoryHealth {
            path: path_str,
            exists: false,
            drive_missing: true,
            writable: false,
            free_bytes: 0,
            total_bytes: 0,
            used_bytes: 0,
            error: Some("Target filesystem mount point does not exist.".to_string()),
        };
    };

    if !existing_dir.is_dir() {
        return DirectoryHealth {
            path: path_str,
            exists,
            drive_missing: false,
            writable: false,
            free_bytes: 0,
            total_bytes: 0,
            used_bytes: 0,
            error: Some(format!("Path is not a directory: {}", existing_dir.display())),
        };
    }

    let (free_bytes, total_bytes) = query_disk_space(&existing_dir).unwrap_or((0, 0));
    let (used_bytes, _) = if exists { dir_stats_recursive(target) } else { (0, 0) };

    match test_write_permission(&existing_dir) {
        Ok(_) => DirectoryHealth {
            path: path_str,
            exists,
            drive_missing: false,
            writable: true,
            free_bytes,
            total_bytes,
            used_bytes,
            error: None,
        },
        Err(err) => DirectoryHealth {
            path: path_str,
            exists,
            drive_missing: false,
            writable: false,
            free_bytes,
            total_bytes,
            used_bytes,
            error: Some(err),
        },
    }
}

pub fn ensure_application_data_tree(root: &Path) -> Result<ManagedAppPaths, String> {
    let health = inspect_directory_health_internal(root);
    if health.drive_missing {
        return Err(health
            .error
            .unwrap_or_else(|| "Selected drive is not mounted".to_string()));
    }
    if !health.writable {
        return Err(health
            .error
            .unwrap_or_else(|| "Selected directory is not writable".to_string()));
    }

    fs::create_dir_all(root).map_err(|e| {
        format!(
            "Failed to create ApplicationData directory {}: {}",
            root.display(),
            e
        )
    })?;

    for sub in APPLICATION_DATA_SUBDIRS {
        let sub_path = root.join(sub);
        fs::create_dir_all(&sub_path).map_err(|e| {
            format!(
                "Failed to create managed subfolder {}: {}",
                sub_path.display(),
                e
            )
        })?;
    }
    let _ = fs::create_dir_all(root.join("Media").join("Stock"));

    Ok(ManagedAppPaths::from_root(root))
}

#[tauri::command]
pub fn get_storage_bootstrap(
    app: AppHandle,
    auth_state: State<'_, AuthorizedDirectoriesState>,
) -> Result<StorageBootstrapStatus, String> {
    let suggested = default_suggested_root();
    match read_bootstrap_config(&app)? {
        Some(cfg) if cfg.setup_completed && cfg.data_root.is_some() => {
            let root_str = cfg.data_root.unwrap();
            let root = PathBuf::from(&root_str);
            auth_state.allow_dir(&root);
            if let Some(ref exp) = cfg.export_root {
                auth_state.allow_dir(Path::new(exp));
            }
            if let Some(ref stk) = cfg.stock_media_root {
                auth_state.allow_dir(Path::new(stk));
            }
            let health = inspect_directory_health_internal(&root);
            if health.drive_missing || !health.exists || !health.writable {
                return Ok(StorageBootstrapStatus {
                    setup_completed: true,
                    storage_unavailable: true,
                    unavailable_reason: health.error.clone().or_else(|| {
                        Some(format!(
                            "Application storage folder not accessible: {}",
                            root_str
                        ))
                    }),
                    data_root: Some(root_str),
                    suggested_root: suggested,
                    paths: None,
                    health,
                });
            }

            let _ = ensure_application_data_tree(&root)?;
            let paths = ManagedAppPaths::from_root_with_overrides(
                &root,
                cfg.stock_media_root.as_deref(),
            );
            Ok(StorageBootstrapStatus {
                setup_completed: true,
                storage_unavailable: false,
                unavailable_reason: None,
                data_root: Some(root_str),
                suggested_root: suggested,
                paths: Some(paths),
                health,
            })
        }
        _ => {
            let health = inspect_directory_health_internal(Path::new(&suggested));
            Ok(StorageBootstrapStatus {
                setup_completed: false,
                storage_unavailable: false,
                unavailable_reason: None,
                data_root: None,
                suggested_root: suggested,
                paths: None,
                health,
            })
        }
    }
}

#[tauri::command]
pub fn inspect_directory_health(path: String) -> DirectoryHealth {
    inspect_directory_health_internal(Path::new(&path))
}

#[tauri::command]
pub fn initialize_application_data_dir(
    app: AppHandle,
    auth_state: State<'_, AuthorizedDirectoriesState>,
    root_path: String,
) -> Result<StorageBootstrapStatus, String> {
    let trimmed = root_path.trim();
    if trimmed.is_empty() {
        return Err("Storage directory path cannot be empty.".to_string());
    }
    let candidate = PathBuf::from(trimmed);
    let _ = ensure_application_data_tree(&candidate)?;
    let canon_root = fs::canonicalize(&candidate).unwrap_or(candidate.clone());
    let existing = read_bootstrap_config(&app)?;
    let existing_export_root = existing.as_ref().and_then(|c| c.export_root.clone());
    let existing_stock_root = existing.and_then(|c| c.stock_media_root);
    let final_paths =
        ManagedAppPaths::from_root_with_overrides(&canon_root, existing_stock_root.as_deref());
    let health = inspect_directory_health_internal(&canon_root);
    auth_state.allow_dir(&canon_root);

    let cfg = BootstrapConfig {
        version: 1,
        setup_completed: true,
        data_root: Some(final_paths.data_root.clone()),
        export_root: existing_export_root,
        stock_media_root: existing_stock_root,
        updated_at: now_millis(),
    };
    write_bootstrap_config(&app, &cfg)?;

    Ok(StorageBootstrapStatus {
        setup_completed: true,
        storage_unavailable: false,
        unavailable_reason: None,
        data_root: Some(final_paths.data_root.clone()),
        suggested_root: final_paths.data_root.clone(),
        paths: Some(final_paths),
        health,
    })
}

fn file_path_to_string(fp: FilePath) -> Result<String, String> {
    match fp {
        FilePath::Path(pb) => Ok(pb.to_string_lossy().to_string()),
        FilePath::Url(url) => url
            .to_file_path()
            .map(|pb| pb.to_string_lossy().to_string())
            .map_err(|_| "Selected URI could not be resolved to local filesystem path".to_string()),
    }
}

#[tauri::command]
pub async fn select_directory_dialog(
    app: AppHandle,
    auth_state: State<'_, AuthorizedDirectoriesState>,
    title: Option<String>,
    default_path: Option<String>,
    save_as_export_dir: Option<bool>,
    save_as_stock_dir: Option<bool>,
) -> Result<Option<String>, String> {
    let mut builder = app
        .dialog()
        .file()
        .set_title(title.as_deref().unwrap_or("Select Folder"));
    if let Some(ref dp) = default_path {
        let p = Path::new(dp);
        if p.exists() {
            builder = builder.set_directory(p);
        }
    }
    let picked = builder.blocking_pick_folder();
    match picked {
        Some(fp) => {
            let selected = file_path_to_string(fp)?;
            let selected_pb = PathBuf::from(&selected);
            auth_state.allow_dir(&selected_pb);
            if save_as_export_dir.unwrap_or(false) || save_as_stock_dir.unwrap_or(false) {
                if let Ok(Some(mut cfg)) = read_bootstrap_config(&app) {
                    if save_as_export_dir.unwrap_or(false) {
                        cfg.export_root = Some(selected.clone());
                    }
                    if save_as_stock_dir.unwrap_or(false) {
                        cfg.stock_media_root = Some(selected.clone());
                    }
                    cfg.updated_at = now_millis();
                    let _ = write_bootstrap_config(&app, &cfg);
                }
            }
            Ok(Some(selected))
        }
        None => Ok(None),
    }
}

#[tauri::command]
pub fn reset_stock_media_dir_to_default(app: AppHandle) -> Result<String, String> {
    let root = resolve_configured_root(&app)?;
    let default_stock = root.join("Media").join("Stock");
    fs::create_dir_all(&default_stock)
        .map_err(|e| format!("Failed creating default stock dir: {}", e))?;
    if let Some(mut cfg) = read_bootstrap_config(&app)? {
        cfg.stock_media_root = None;
        cfg.updated_at = now_millis();
        write_bootstrap_config(&app, &cfg)?;
    }
    Ok(default_stock.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn select_media_files_dialog(
    app: AppHandle,
    multiple: Option<bool>,
    media_filter: Option<String>,
) -> Result<Vec<String>, String> {
    let allow_multiple = multiple.unwrap_or(true);
    let mut builder = app.dialog().file().set_title("Import Media Files");

    match media_filter.as_deref() {
        Some("video") => {
            builder = builder.add_filter(
                "Video Files",
                &["mp4", "mov", "mkv", "webm", "avi", "m4v", "mts", "m2ts", "ts"],
            );
        }
        Some("audio") => {
            builder = builder.add_filter(
                "Audio Files",
                &["mp3", "wav", "aac", "m4a", "ogg", "opus", "flac"],
            );
        }
        Some("image") => {
            builder = builder.add_filter(
                "Image Files",
                &["png", "jpg", "jpeg", "webp", "gif", "bmp", "svg"],
            );
        }
        _ => {
            builder = builder
                .add_filter(
                    "All Supported Media",
                    &[
                        "mp4", "mov", "mkv", "webm", "avi", "m4v", "mts", "m2ts", "ts", "mp3",
                        "wav", "aac", "m4a", "ogg", "opus", "flac", "png", "jpg", "jpeg", "webp",
                        "gif", "bmp",
                    ],
                )
                .add_filter(
                    "Video Files",
                    &["mp4", "mov", "mkv", "webm", "avi", "m4v", "mts", "m2ts", "ts"],
                )
                .add_filter(
                    "Audio Files",
                    &["mp3", "wav", "aac", "m4a", "ogg", "opus", "flac"],
                )
                .add_filter(
                    "Image Files",
                    &["png", "jpg", "jpeg", "webp", "gif", "bmp"],
                );
        }
    }

    if allow_multiple {
        let files = builder.blocking_pick_files().unwrap_or_default();
        let mut paths = Vec::with_capacity(files.len());
        for fp in files {
            paths.push(file_path_to_string(fp)?);
        }
        Ok(paths)
    } else {
        match builder.blocking_pick_file() {
            Some(fp) => Ok(vec![file_path_to_string(fp)?]),
            None => Ok(Vec::new()),
        }
    }
}

pub fn stream_copy_verified(src: &Path, dst: &Path) -> Result<u64, String> {
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed creating target dir {}: {}", parent.display(), e))?;
    }
    let src_meta = fs::metadata(src)
        .map_err(|e| format!("Failed to read source metadata {}: {}", src.display(), e))?;
    let expected_len = src_meta.len();

    let mut reader = fs::File::open(src)
        .map_err(|e| format!("Failed to open source file {}: {}", src.display(), e))?;
    let tmp_dst = dst.with_extension("copy.tmp");
    let mut writer = fs::File::create(&tmp_dst)
        .map_err(|e| format!("Failed to create destination file {}: {}", tmp_dst.display(), e))?;

    let mut buf = vec![0u8; 512 * 1024];
    let mut copied = 0u64;
    loop {
        let n = reader
            .read(&mut buf)
            .map_err(|e| format!("Read error copying {}: {}", src.display(), e))?;
        if n == 0 {
            break;
        }
        writer
            .write_all(&buf[..n])
            .map_err(|e| format!("Write error copying {}: {}", dst.display(), e))?;
        copied += n as u64;
    }
    writer
        .flush()
        .map_err(|e| format!("Flush error copying {}: {}", dst.display(), e))?;
    drop(writer);

    if copied != expected_len {
        let _ = fs::remove_file(&tmp_dst);
        return Err(format!(
            "Verification failed for {}: copied {} bytes of {} expected",
            dst.display(),
            copied,
            expected_len
        ));
    }

    fs::rename(&tmp_dst, dst)
        .map_err(|e| format!("Failed finalizing {}: {}", dst.display(), e))?;
    Ok(copied)
}

fn rewrite_project_json_paths(value: &mut Value, old_root: &str, new_root: &str) -> bool {
    let mut changed = false;
    match value {
        Value::String(s) => {
            if starts_with_path_prefix(s, old_root) {
                let suffix = &s[old_root.len()..];
                let replaced = format!("{}{}", new_root, suffix);
                *s = replaced;
                changed = true;
            }
        }
        Value::Array(arr) => {
            for item in arr {
                if rewrite_project_json_paths(item, old_root, new_root) {
                    changed = true;
                }
            }
        }
        Value::Object(map) => {
            for (k, v) in map.iter_mut() {
                // Keep external originalPath intact when it was outside old_root,
                // which starts_with_path_prefix already enforces naturally.
                if k == "originalPath" {
                    if let Value::String(orig) = v {
                        if starts_with_path_prefix(orig, old_root) {
                            let suffix = &orig[old_root.len()..];
                            *orig = format!("{}{}", new_root, suffix);
                            changed = true;
                        }
                    }
                    continue;
                }
                if rewrite_project_json_paths(v, old_root, new_root) {
                    changed = true;
                }
            }
        }
        _ => {}
    }
    changed
}

fn starts_with_path_prefix(value: &str, prefix: &str) -> bool {
    #[cfg(target_os = "windows")]
    {
        let norm_v = value.replace('/', "\\").to_ascii_lowercase();
        let norm_p = prefix
            .replace('/', "\\")
            .trim_end_matches('\\')
            .to_ascii_lowercase();
        if norm_v == norm_p {
            return true;
        }
        norm_v.starts_with(&(norm_p + "\\"))
    }
    #[cfg(not(target_os = "windows"))]
    {
        let norm_p = prefix.trim_end_matches('/');
        if value == norm_p {
            return true;
        }
        value.starts_with(&(norm_p.to_string() + "/"))
    }
}

fn copy_managed_subdir_recursive(
    src_dir: &Path,
    dst_dir: &Path,
    copied_files: &mut u64,
    copied_bytes: &mut u64,
) -> Result<(), String> {
    if !src_dir.exists() {
        return Ok(());
    }
    fs::create_dir_all(dst_dir)
        .map_err(|e| format!("Failed creating dir {}: {}", dst_dir.display(), e))?;

    for entry in fs::read_dir(src_dir)
        .map_err(|e| format!("Failed reading {}: {}", src_dir.display(), e))?
    {
        let entry = entry.map_err(|e| format!("Dir entry error: {}", e))?;
        let src_path = entry.path();
        let dst_path = dst_dir.join(entry.file_name());
        if src_path.is_dir() {
            copy_managed_subdir_recursive(&src_path, &dst_path, copied_files, copied_bytes)?;
        } else if src_path.is_file() {
            let bytes = stream_copy_verified(&src_path, &dst_path)?;
            *copied_files += 1;
            *copied_bytes += bytes;
        }
    }
    Ok(())
}

pub fn migrate_application_data_internal(
    old_root: &Path,
    new_root: &Path,
    remove_source_managed: bool,
    mut on_progress: impl FnMut(&str, u64),
) -> Result<(ManagedAppPaths, u64, u64, u64, bool), String> {
    let new_health = inspect_directory_health_internal(new_root);
    if new_health.drive_missing {
        return Err(new_health
            .error
            .unwrap_or_else(|| "Destination drive is unavailable".to_string()));
    }
    if !new_health.writable {
        return Err(new_health
            .error
            .unwrap_or_else(|| "Destination folder is not writable".to_string()));
    }

    if old_root.exists() {
        let canon_old = fs::canonicalize(old_root)
            .map_err(|e| format!("Source directory inaccessible: {}", e))?;
        fs::create_dir_all(new_root)
            .map_err(|e| format!("Cannot create target directory: {}", e))?;
        let canon_new = fs::canonicalize(new_root)
            .map_err(|e| format!("Target directory inaccessible: {}", e))?;

        if canon_old == canon_new {
            return Err("New storage folder is identical to current storage folder.".to_string());
        }
        if canon_new.starts_with(&canon_old) {
            return Err(
                "Destination folder cannot be inside the current ApplicationData directory."
                    .to_string(),
            );
        }
    }

    let (needed_bytes, _) = if old_root.exists() {
        dir_stats_recursive(old_root)
    } else {
        (0, 0)
    };
    let safety_headroom = 50 * 1024 * 1024u64;
    if new_health.free_bytes > 0 && new_health.free_bytes < needed_bytes.saturating_add(safety_headroom) {
        return Err(format!(
            "Insufficient disk space at destination (need ~{} MB, {} MB available).",
            (needed_bytes + safety_headroom) / (1024 * 1024),
            new_health.free_bytes / (1024 * 1024)
        ));
    }

    let _ = ensure_application_data_tree(new_root)?;
    let canon_old = fs::canonicalize(old_root).unwrap_or_else(|_| old_root.to_path_buf());
    let canon_new = fs::canonicalize(new_root).unwrap_or_else(|_| new_root.to_path_buf());
    let old_root_str = canon_old.to_string_lossy().to_string();
    let new_root_str = canon_new.to_string_lossy().to_string();

    let mut total_files = 0u64;
    let mut total_bytes = 0u64;

    for (idx, sub) in APPLICATION_DATA_SUBDIRS.iter().enumerate() {
        let pct = ((idx as u64 + 1) * 85) / (APPLICATION_DATA_SUBDIRS.len() as u64);
        on_progress(&format!("Copying {}...", sub), pct);
        if canon_old.exists() {
            copy_managed_subdir_recursive(
                &canon_old.join(sub),
                &canon_new.join(sub),
                &mut total_files,
                &mut total_bytes,
            )?;
        }
    }

    // Rewrite internal managed paths inside Projects/*.json
    on_progress("Updating project references...", 92);
    let mut updated_projects = 0u64;
    let new_projects_dir = canon_new.join("Projects");
    if let Ok(entries) = fs::read_dir(&new_projects_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.extension().and_then(|e| e.to_str()) == Some("json") {
                if let Ok(raw) = fs::read_to_string(&p) {
                    if let Ok(mut json_val) = serde_json::from_str::<Value>(&raw) {
                        if rewrite_project_json_paths(&mut json_val, &old_root_str, &new_root_str) {
                            if let Ok(pretty) = serde_json::to_string_pretty(&json_val) {
                                let tmp = p.with_extension("json.tmp");
                                if fs::write(&tmp, pretty.as_bytes()).is_ok() {
                                    let _ = fs::rename(&tmp, &p);
                                    updated_projects += 1;
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    let mut source_cleaned = false;
    if remove_source_managed && canon_old.exists() {
        on_progress("Verifying and cleaning previous managed cache...", 98);
        let mut all_ok = true;
        for sub in APPLICATION_DATA_SUBDIRS {
            let src_sub = canon_old.join(sub);
            let dst_sub = canon_new.join(sub);
            let (sb, sf) = dir_stats_recursive(&src_sub);
            let (db, df) = dir_stats_recursive(&dst_sub);
            if sf > df || sb > db {
                all_ok = false;
                break;
            }
        }
        if all_ok {
            for sub in APPLICATION_DATA_SUBDIRS {
                let src_sub = canon_old.join(sub);
                if src_sub.exists() {
                    let _ = fs::remove_dir_all(&src_sub);
                }
            }
            source_cleaned = true;
        }
    }

    on_progress("Migration complete", 100);
    Ok((
        ManagedAppPaths::from_root(&canon_new),
        total_files,
        total_bytes,
        updated_projects,
        source_cleaned,
    ))
}

#[tauri::command]
pub async fn migrate_application_data_dir(
    app: AppHandle,
    auth_state: State<'_, AuthorizedDirectoriesState>,
    new_root: String,
    remove_source_managed: Option<bool>,
) -> Result<StorageMigrationResult, String> {
    let old_cfg = read_bootstrap_config(&app)?;
    let old_root = match old_cfg {
        Some(ref cfg) => cfg
            .data_root
            .clone()
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(default_suggested_root())),
        None => PathBuf::from(default_suggested_root()),
    };
    let target_root = PathBuf::from(new_root.trim());
    let remove_old = remove_source_managed.unwrap_or(false);
    let app_clone = app.clone();

    let (paths, copied_files, copied_bytes, updated_projects, source_cleaned) =
        tauri::async_runtime::spawn_blocking(move || {
            migrate_application_data_internal(&old_root, &target_root, remove_old, |stage, pct| {
                let _ = app_clone.emit(
                    "storage-migration-progress",
                    serde_json::json!({ "stage": stage, "percent": pct }),
                );
            })
        })
        .await
        .map_err(|e| format!("Storage migration worker error: {}", e))??;

    auth_state.allow_dir(Path::new(&paths.data_root));
    let export_root = old_cfg.as_ref().and_then(|c| c.export_root.clone());
    let stock_media_root = old_cfg.and_then(|c| c.stock_media_root);
    let final_paths = ManagedAppPaths::from_root_with_overrides(
        Path::new(&paths.data_root),
        stock_media_root.as_deref(),
    );
    let cfg = BootstrapConfig {
        version: 1,
        setup_completed: true,
        data_root: Some(final_paths.data_root.clone()),
        export_root,
        stock_media_root,
        updated_at: now_millis(),
    };
    write_bootstrap_config(&app, &cfg)?;

    Ok(StorageMigrationResult {
        new_root: final_paths.data_root.clone(),
        paths: final_paths,
        copied_files,
        copied_bytes,
        updated_projects,
        source_cleaned,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn creates_all_required_subdirectories_and_migrates_safely() {
        let base = std::env::temp_dir().join(format!("winecut_storage_test_{}", now_millis()));
        let old_root = base.join("OldRoot");
        let new_root = base.join("NewRoot");
        let external_orig = base.join("UserExternalCamera").join("clip_raw.mp4");
        fs::create_dir_all(external_orig.parent().unwrap()).unwrap();
        fs::write(&external_orig, b"raw-original-video-bytes").unwrap();

        let paths = ensure_application_data_tree(&old_root).unwrap();
        for sub in APPLICATION_DATA_SUBDIRS {
            assert!(old_root.join(sub).is_dir(), "missing subdir {}", sub);
        }

        // Write a mock project JSON with both managed and external original paths
        let managed_thumb = PathBuf::from(&paths.thumbnails_dir).join("asset1.jpg");
        fs::write(&managed_thumb, b"thumb-bytes").unwrap();
        let proj_json = serde_json::json!({
            "id": "proj1",
            "assets": [{
                "id": "asset1",
                "originalPath": external_orig.to_string_lossy().to_string(),
                "thumbnailPath": managed_thumb.to_string_lossy().to_string()
            }]
        });
        fs::write(
            PathBuf::from(&paths.projects_dir).join("proj1.json"),
            serde_json::to_string_pretty(&proj_json).unwrap(),
        )
        .unwrap();

        let (migrated_paths, files, _bytes, updated_projects, cleaned) =
            migrate_application_data_internal(&old_root, &new_root, true, |_, _| {}).unwrap();

        assert!(files >= 2);
        assert_eq!(updated_projects, 1);
        assert!(cleaned);
        // External original user video MUST NOT be modified or deleted!
        assert!(external_orig.exists());

        let migrated_proj_raw =
            fs::read_to_string(PathBuf::from(&migrated_paths.projects_dir).join("proj1.json"))
                .unwrap();
        let migrated_proj: Value = serde_json::from_str(&migrated_proj_raw).unwrap();
        assert_eq!(
            migrated_proj["assets"][0]["originalPath"].as_str().unwrap(),
            external_orig.to_string_lossy()
        );
        assert!(migrated_proj["assets"][0]["thumbnailPath"]
            .as_str()
            .unwrap()
            .starts_with(&migrated_paths.data_root));

        let _ = fs::remove_dir_all(&base);
    }
}
