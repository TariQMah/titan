//! Titan content packs: list / install / update / verify / repair / uninstall
//! into `tf/custom/titan-<key>/`.
//!
//! Install pipeline: fetch manifest → validate → delta plan against the
//! installed state → disk-space check → stage into
//! `tf/titan_staging/packs/<key>` (unchanged files hard-linked or copied and
//! re-hashed, changed files downloaded in parallel with resume/retry and
//! sha256 verification) → atomic swap (rename current → `.old`, staging →
//! target, delete `.old`; an interrupted swap is recovered at the next job).

pub mod download;
pub mod manifest;

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use futures_util::{stream, StreamExt, TryStreamExt};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};
use tokio_util::sync::CancellationToken;

use self::download::Counters;
use self::manifest::{
    is_valid_key, join_safe, pack_dir_name, LocalFile, LocalPack, Manifest, PackStatus,
    PackSummary, PACK_PREFIX, STATE_FILE,
};
use crate::api;
use crate::error::{AppError, AppResult};
use crate::fsutil;
use crate::state::AppState;
use crate::tf2::Tf2Install;

pub const EVENT_PROGRESS: &str = "content://progress";
/// Free space kept in reserve on top of the download size.
const DISK_MARGIN: u64 = 64 * 1024 * 1024;
const TICK: Duration = Duration::from_millis(200);
/// Window for the download speed (samples of `TICK`).
const SPEED_WINDOW: usize = 15;
/// Parallel hashing of reused files while staging.
const STAGE_CONCURRENCY: usize = 4;

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Phase {
    Fetching,
    Planning,
    Staging,
    Downloading,
    Verifying,
    Installing,
    Done,
    Cancelled,
    Failed,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressEvent {
    pub key: String,
    pub phase: Phase,
    pub bytes_done: u64,
    pub bytes_total: u64,
    pub files_done: u64,
    pub files_total: u64,
    pub bytes_per_sec: u64,
    pub message: Option<String>,
}

impl ProgressEvent {
    fn new(key: &str, phase: Phase) -> Self {
        Self {
            key: key.to_owned(),
            phase,
            bytes_done: 0,
            bytes_total: 0,
            files_done: 0,
            files_total: 0,
            bytes_per_sec: 0,
            message: None,
        }
    }
}

fn emit(app: &AppHandle, event: ProgressEvent) {
    if let Err(e) = app.emit(EVENT_PROGRESS, event) {
        log::debug!("progress emit failed: {e}");
    }
}

pub fn job_key(key: &str) -> String {
    format!("content:{key}")
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or_default()
}

/* ------------------------------ local layout ------------------------------ */

struct PackPaths {
    enabled: PathBuf,
    disabled: PathBuf,
    staging: PathBuf,
    old: PathBuf,
}

impl PackPaths {
    fn new(tf2: &Tf2Install, key: &str) -> Self {
        let dir = pack_dir_name(key);
        let staging_root = tf2.packs_staging_dir();
        Self {
            enabled: tf2.custom_dir.join(&dir),
            disabled: tf2.disabled_dir().join(&dir),
            staging: staging_root.join(key),
            old: staging_root.join(format!("{key}.old")),
        }
    }

    /// Where the pack currently lives (disabled packs are updated in place).
    fn current(&self) -> (&Path, bool) {
        if !self.enabled.exists() && self.disabled.exists() {
            (&self.disabled, true)
        } else {
            (&self.enabled, false)
        }
    }

    /// Undoes a swap interrupted between its two renames (crash / power
    /// loss): the pack folder is gone but `<key>.old` still holds it.
    async fn recover(&self) -> AppResult<()> {
        let exists = |p: &Path| p.try_exists().unwrap_or(true);
        if !exists(&self.enabled) && !exists(&self.disabled) && self.old.is_dir() {
            log::warn!(
                "recovering {} from an interrupted update",
                self.enabled.display()
            );
            if let Some(parent) = self.enabled.parent() {
                tokio::fs::create_dir_all(parent).await?;
            }
            fsutil::rename_retry_async(&self.old, &self.enabled).await?;
        }
        Ok(())
    }
}

async fn read_local(dir: &Path) -> Option<LocalPack> {
    let bytes = tokio::fs::read(dir.join(STATE_FILE)).await.ok()?;
    serde_json::from_slice(&bytes).ok()
}

/// Hashes every file actually on disk (repair / unknown state). Checks
/// `cancel` between files and reports `(files_done, files_total)`.
async fn scan_disk(
    dir: PathBuf,
    cancel: CancellationToken,
    progress: impl Fn(u64, u64) + Send + 'static,
) -> AppResult<Vec<LocalFile>> {
    tokio::task::spawn_blocking(move || -> AppResult<Vec<LocalFile>> {
        let mut out = Vec::new();
        if !dir.is_dir() {
            return Ok(out);
        }
        let mut paths = Vec::new();
        for entry in walkdir::WalkDir::new(&dir).follow_links(false) {
            let entry = entry.map_err(|e| AppError::Io(e.into()))?;
            if !entry.file_type().is_file() {
                continue;
            }
            let Ok(rel) = entry.path().strip_prefix(&dir) else {
                continue;
            };
            let path = rel
                .components()
                .map(|c| c.as_os_str().to_string_lossy())
                .collect::<Vec<_>>()
                .join("/");
            if path == STATE_FILE || path.ends_with(".part") {
                continue;
            }
            paths.push((path, entry.path().to_path_buf()));
        }
        let total = paths.len() as u64;
        for (i, (path, full)) in paths.into_iter().enumerate() {
            if cancel.is_cancelled() {
                return Err(AppError::Cancelled);
            }
            let (sha256, size) = download::hash_file_blocking(&full)?;
            out.push(LocalFile { path, size, sha256 });
            progress(i as u64 + 1, total);
        }
        Ok(out)
    })
    .await?
}

/// Whether `dir`'s volume supports hard links (exFAT / FAT32 don't; kept
/// files are then copied and need disk space too).
async fn hard_links_supported(dir: PathBuf) -> bool {
    tokio::task::spawn_blocking(move || {
        let probe = dir.join(".titan-link-probe");
        let link = dir.join(".titan-link-probe-2");
        let _ = std::fs::remove_file(&link);
        let ok = std::fs::write(&probe, b"x").is_ok() && std::fs::hard_link(&probe, &link).is_ok();
        let _ = std::fs::remove_file(&probe);
        let _ = std::fs::remove_file(&link);
        ok
    })
    .await
    .unwrap_or(false)
}

fn available_space(path: &Path) -> AppResult<u64> {
    Ok(fs4::available_space(path)?)
}

/* -------------------------------- listing --------------------------------- */

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalInfo {
    pub version: String,
    pub tree_hash: String,
    pub installed_at: u64,
    pub size: u64,
    pub file_count: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackView {
    pub key: String,
    pub name: String,
    pub description: String,
    pub remote: Option<PackSummary>,
    pub local: Option<LocalInfo>,
    pub status: PackStatus,
    pub busy: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentOverview {
    pub packs: Vec<PackView>,
    pub tf2_found: bool,
    /// Set when the server could not be reached (local data still listed).
    pub offline_reason: Option<String>,
    pub free_space: Option<u64>,
}

#[derive(Deserialize)]
struct PacksResponse {
    packs: Vec<PackSummary>,
}

async fn local_packs(tf2: &Tf2Install) -> Vec<(LocalPack, bool)> {
    let mut out = Vec::new();
    for (dir, disabled) in [(tf2.custom_dir.clone(), false), (tf2.disabled_dir(), true)] {
        let Ok(mut entries) = tokio::fs::read_dir(&dir).await else {
            continue;
        };
        while let Ok(Some(entry)) = entries.next_entry().await {
            let name = entry.file_name().to_string_lossy().into_owned();
            let Some(key) = name.strip_prefix(PACK_PREFIX) else {
                continue;
            };
            if !is_valid_key(key) {
                continue;
            }
            if let Some(local) = read_local(&entry.path()).await {
                if local.key == key {
                    out.push((local, disabled));
                }
            }
        }
    }
    out
}

#[tauri::command]
pub async fn list_content_packs(state: State<'_, AppState>) -> AppResult<ContentOverview> {
    let (remote, offline_reason) =
        match api::get_json::<PacksResponse>(&state, "/content/packs").await {
            Ok(r) => {
                log::info!(
                    "content packs: {} from {}",
                    r.packs.len(),
                    state.settings.read().await.site_origin()
                );
                (r.packs, None)
            }
            Err(e) => {
                log::warn!("cannot fetch content packs: {e}");
                (Vec::new(), Some(e.to_string()))
            }
        };
    let tf2 = state.tf2().await.ok();
    let locals = match &tf2 {
        Some(tf2) => local_packs(tf2).await,
        None => Vec::new(),
    };
    let running: HashSet<String> = state.running_jobs().into_iter().collect();

    let mut packs: Vec<PackView> = remote
        .iter()
        .map(|r| {
            let local = locals.iter().find(|(l, _)| l.key == r.key);
            PackView {
                key: r.key.clone(),
                name: r.name.clone(),
                description: r.description.clone(),
                remote: Some(r.clone()),
                local: local.map(|(l, _)| local_info(l)),
                status: manifest::status(
                    Some(r),
                    local.map(|(l, _)| l),
                    local.is_some_and(|(_, d)| *d),
                ),
                busy: running.contains(&job_key(&r.key)),
            }
        })
        .collect();
    // Installed packs the server no longer offers (only when online, so an
    // outage doesn't mark everything as removed).
    if offline_reason.is_none() {
        for (local, disabled) in &locals {
            if !remote.iter().any(|r| r.key == local.key) {
                packs.push(PackView {
                    key: local.key.clone(),
                    name: local.name.clone(),
                    description: String::new(),
                    remote: None,
                    local: Some(local_info(local)),
                    status: manifest::status(None, Some(local), *disabled),
                    busy: running.contains(&job_key(&local.key)),
                });
            }
        }
    } else {
        for (local, disabled) in &locals {
            packs.push(PackView {
                key: local.key.clone(),
                name: local.name.clone(),
                description: String::new(),
                remote: None,
                local: Some(local_info(local)),
                status: if *disabled {
                    PackStatus::Disabled
                } else {
                    PackStatus::Installed
                },
                busy: running.contains(&job_key(&local.key)),
            });
        }
    }
    let free_space = tf2.as_ref().and_then(|t| available_space(&t.tf_dir).ok());
    Ok(ContentOverview {
        packs,
        tf2_found: tf2.is_some(),
        offline_reason,
        free_space,
    })
}

fn local_info(local: &LocalPack) -> LocalInfo {
    LocalInfo {
        version: local.version.clone(),
        tree_hash: local.tree_hash.clone(),
        installed_at: local.installed_at,
        size: local.total_size(),
        file_count: local.files.len() as u64,
    }
}

/* ----------------------------- install/update ----------------------------- */

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum InstallMode {
    /// Install or delta-update using the recorded state.
    #[default]
    Install,
    /// Re-hash files on disk and fix anything missing or corrupted.
    Repair,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallReport {
    pub key: String,
    pub version: String,
    pub downloaded_files: u64,
    pub downloaded_bytes: u64,
    pub reused_files: u64,
    pub removed_files: u64,
    pub up_to_date: bool,
}

async fn fetch_manifest(state: &AppState, key: &str) -> AppResult<Manifest> {
    let manifest: Manifest = api::get_json_limited(
        state,
        &format!("/content/packs/{key}/manifest"),
        manifest::MAX_MANIFEST_BYTES,
    )
    .await?;
    manifest::validate_manifest(&manifest)?;
    if manifest.summary.key != key {
        return Err(AppError::invalid("manifest key mismatch"));
    }
    Ok(manifest)
}

fn local_state(manifest: &Manifest, files: Vec<LocalFile>) -> LocalPack {
    LocalPack {
        key: manifest.summary.key.clone(),
        name: manifest.summary.name.clone(),
        version: manifest.summary.version.clone(),
        tree_hash: manifest.summary.tree_hash.clone(),
        installed_at: now_secs(),
        files,
    }
}

async fn write_state(dir: &Path, local: &LocalPack) -> AppResult<()> {
    let tmp = dir.join(format!("{STATE_FILE}.tmp"));
    tokio::fs::write(&tmp, serde_json::to_vec_pretty(local)?).await?;
    fsutil::rename_retry_async(&tmp, &dir.join(STATE_FILE)).await?;
    Ok(())
}

/// Hard link (same volume, instant) with copy fallback.
async fn link_or_copy(src: PathBuf, dst: PathBuf) -> std::io::Result<()> {
    tokio::task::spawn_blocking(move || {
        if let Some(parent) = dst.parent() {
            std::fs::create_dir_all(parent)?;
        }
        match std::fs::remove_file(&dst) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(e),
        }
        if std::fs::hard_link(&src, &dst).is_err() {
            std::fs::copy(&src, &dst)?;
        }
        Ok(())
    })
    .await
    .map_err(std::io::Error::other)?
}

/// Removes everything in `dir` that isn't one of `keep` (stale staging data).
async fn prune(dir: PathBuf, keep: HashSet<String>) -> AppResult<()> {
    tokio::task::spawn_blocking(move || -> AppResult<()> {
        if !dir.is_dir() {
            return Ok(());
        }
        let mut dirs = Vec::new();
        for entry in walkdir::WalkDir::new(&dir)
            .min_depth(1)
            .contents_first(true)
        {
            let entry = entry.map_err(|e| AppError::Io(e.into()))?;
            let Ok(rel) = entry.path().strip_prefix(&dir) else {
                continue;
            };
            let rel = rel
                .components()
                .map(|c| c.as_os_str().to_string_lossy())
                .collect::<Vec<_>>()
                .join("/");
            if entry.file_type().is_dir() {
                dirs.push(entry.path().to_path_buf());
            } else if !keep.contains(&rel) {
                std::fs::remove_file(entry.path())?;
            }
        }
        for d in dirs {
            // Only succeeds when empty.
            let _ = std::fs::remove_dir(d);
        }
        Ok(())
    })
    .await?
}

async fn remove_dir_if_exists(path: &Path) -> AppResult<()> {
    let path = path.to_path_buf();
    tokio::task::spawn_blocking(move || fsutil::remove_dir_if_exists(&path)).await?
}

/// Atomic swap: target → old, staging → target, delete old. Renames retry
/// briefly while TF2 / antivirus hold files and fail with the path.
async fn swap_into_place(staging: &Path, target: &Path, old: &Path) -> AppResult<()> {
    if let Some(parent) = target.parent() {
        tokio::fs::create_dir_all(parent).await?;
    }
    if let Some(parent) = old.parent() {
        tokio::fs::create_dir_all(parent).await?;
    }
    let had_target = tokio::fs::try_exists(target).await.unwrap_or(false);
    if had_target {
        // Leftover from an earlier run; the current install is in `target`.
        remove_dir_if_exists(old).await?;
        fsutil::rename_retry_async(target, old).await?;
    }
    if let Err(e) = fsutil::rename_retry_async(staging, target).await {
        if had_target {
            if let Err(rollback) = fsutil::rename_retry_async(old, target).await {
                log::error!("rollback failed: {rollback}");
            }
        }
        return Err(e);
    }
    // Only now that the new version is in place is the old copy dropped.
    if let Err(e) = remove_dir_if_exists(old).await {
        log::warn!("could not remove {}: {e}", old.display());
    }
    Ok(())
}

async fn run_install(
    app: &AppHandle,
    state: &AppState,
    key: &str,
    mode: InstallMode,
    cancel: &CancellationToken,
) -> AppResult<InstallReport> {
    emit(app, ProgressEvent::new(key, Phase::Fetching));
    let manifest = fetch_manifest(state, key).await?;
    let tf2 = state.tf2().await?;
    let paths = PackPaths::new(&tf2, key);
    paths.recover().await?;
    let (target, _) = paths.current();
    let target = target.to_path_buf();

    emit(app, ProgressEvent::new(key, Phase::Planning));
    let recorded = read_local(&target).await;
    let local_files = match (&recorded, mode) {
        (Some(local), InstallMode::Install) if local.key == key => local.files.clone(),
        _ => {
            let (app, key_owned) = (app.clone(), key.to_owned());
            scan_disk(
                target.clone(),
                cancel.clone(),
                move |files_done, files_total| {
                    emit(
                        &app,
                        ProgressEvent {
                            files_done,
                            files_total,
                            ..ProgressEvent::new(&key_owned, Phase::Planning)
                        },
                    );
                },
            )
            .await?
        }
    };
    let plan = manifest::plan(&manifest, &local_files);
    if cancel.is_cancelled() {
        return Err(AppError::Cancelled);
    }

    let up_to_date = plan.is_noop()
        && recorded
            .as_ref()
            .is_some_and(|l| l.tree_hash == manifest.summary.tree_hash);
    if plan.is_noop() && target.is_dir() {
        // Files match; refresh the state file (version label may differ).
        let files = manifest
            .files
            .iter()
            .map(|f| LocalFile {
                path: f.path.clone(),
                size: f.size,
                sha256: f.sha256.clone(),
            })
            .collect();
        write_state(&target, &local_state(&manifest, files)).await?;
        return Ok(InstallReport {
            key: key.to_owned(),
            version: manifest.summary.version,
            downloaded_files: 0,
            downloaded_bytes: 0,
            reused_files: plan.keep.len() as u64,
            removed_files: 0,
            up_to_date,
        });
    }

    // Files already fully staged by an interrupted run are reused.
    tokio::fs::create_dir_all(&paths.staging).await?;
    let mut pending = Vec::new();
    for file in &plan.download {
        let dst = join_safe(&paths.staging, &file.path)?;
        if !is_staged(&dst, file).await {
            pending.push(file.clone());
        }
    }

    // Disk space: pending downloads, plus the reused files when they have
    // to be copied (no hard links on exFAT / FAT32), plus a margin.
    let links = hard_links_supported(paths.staging.clone()).await;
    let needed = pending
        .iter()
        .map(|f| f.size)
        .fold(0u64, u64::saturating_add)
        .saturating_add(if links { 0 } else { plan.keep_bytes() })
        .saturating_add(DISK_MARGIN);
    let available = available_space(&paths.staging)?;
    if available < needed {
        return Err(AppError::DiskSpace { needed, available });
    }

    // Stage unchanged files from the current install and re-hash them: the
    // recorded state is not trusted, anything that doesn't match is fetched.
    let refetch = stage_kept_files(app, key, &plan.keep, &target, &paths.staging, cancel).await?;
    let reused_files = (plan.keep.len() - refetch.len()) as u64;
    pending.extend(refetch);
    let bytes_total: u64 = pending.iter().map(|f| f.size).fold(0, u64::saturating_add);
    let files_total = pending.len() as u64;

    // Parallel downloads + progress ticker.
    let counters = Arc::new(Counters::default());
    let ticker_stop = CancellationToken::new();
    let ticker = {
        let app = app.clone();
        let key = key.to_owned();
        let counters = Arc::clone(&counters);
        let stop = ticker_stop.clone();
        tauri::async_runtime::spawn(async move {
            // Speed over a sliding window of what this run downloaded
            // (resumed `.part` bytes excluded).
            let mut samples: std::collections::VecDeque<(Instant, u64)> =
                std::collections::VecDeque::new();
            loop {
                let now = Instant::now();
                let fetched = counters.fetched();
                samples.push_back((now, fetched));
                if samples.len() > SPEED_WINDOW {
                    samples.pop_front();
                }
                let bytes_per_sec = samples.front().map_or(0, |(t, b)| {
                    let secs = now.duration_since(*t).as_secs_f64();
                    if secs > 0.0 {
                        (fetched.saturating_sub(*b) as f64 / secs) as u64
                    } else {
                        0
                    }
                });
                emit(
                    &app,
                    ProgressEvent {
                        bytes_done: counters.bytes.load(Ordering::Relaxed),
                        bytes_total,
                        files_done: counters.files.load(Ordering::Relaxed),
                        files_total,
                        bytes_per_sec,
                        ..ProgressEvent::new(&key, Phase::Downloading)
                    },
                );
                tokio::select! {
                    () = tokio::time::sleep(TICK) => {}
                    () = stop.cancelled() => break,
                }
            }
        })
    };
    let concurrency = usize::from(state.settings.read().await.concurrency.max(1));
    let client = state.download_http.clone();
    let result = stream::iter(pending.iter().map(Ok::<_, AppError>))
        .try_for_each_concurrent(concurrency, |file| {
            let client = client.clone();
            let counters = Arc::clone(&counters);
            let staging = paths.staging.clone();
            async move {
                let dest = join_safe(&staging, &file.path)?;
                download::download_file(&client, file, &dest, &counters, cancel).await
            }
        })
        .await;
    ticker_stop.cancel();
    let _ = ticker.await;
    result?;

    // Final layout check: every manifest file present with the right size
    // (contents were hashed while downloading / staging).
    emit(app, ProgressEvent::new(key, Phase::Verifying));
    for file in &manifest.files {
        let path = join_safe(&paths.staging, &file.path)?;
        let size = tokio::fs::metadata(&path)
            .await
            .map(|m| m.len())
            .map_err(|_| AppError::Checksum {
                path: file.path.clone(),
            })?;
        if size != file.size {
            return Err(AppError::Checksum {
                path: file.path.clone(),
            });
        }
    }
    let keep: HashSet<String> = manifest.files.iter().map(|f| f.path.clone()).collect();
    prune(paths.staging.clone(), keep).await?;
    let files = manifest
        .files
        .iter()
        .map(|f| LocalFile {
            path: f.path.clone(),
            size: f.size,
            sha256: f.sha256.clone(),
        })
        .collect();
    write_state(&paths.staging, &local_state(&manifest, files)).await?;
    if cancel.is_cancelled() {
        return Err(AppError::Cancelled);
    }

    emit(app, ProgressEvent::new(key, Phase::Installing));
    // Resolved again right before the swap (the job lock keeps custom-folder
    // commands from moving the pack meanwhile).
    let (target, _) = paths.current();
    swap_into_place(&paths.staging, target, &paths.old).await?;

    Ok(InstallReport {
        key: key.to_owned(),
        version: manifest.summary.version,
        downloaded_files: files_total,
        downloaded_bytes: bytes_total,
        reused_files,
        removed_files: plan.remove.len() as u64,
        up_to_date: false,
    })
}

/// True when `dst` already holds exactly `file` (size + sha256).
async fn is_staged(dst: &Path, file: &manifest::ManifestFile) -> bool {
    match tokio::fs::metadata(dst).await {
        Ok(meta) if meta.len() == file.size => download::hash_file(dst.to_path_buf())
            .await
            .is_ok_and(|(sha, _)| sha == file.sha256),
        _ => false,
    }
}

/// Hard-links (or copies) every kept file into staging and verifies its
/// sha256. Returns the files that must be downloaded instead.
async fn stage_kept_files(
    app: &AppHandle,
    key: &str,
    keep: &[manifest::ManifestFile],
    target: &Path,
    staging: &Path,
    cancel: &CancellationToken,
) -> AppResult<Vec<manifest::ManifestFile>> {
    let files_total = keep.len() as u64;
    let progress = |files_done: u64| {
        emit(
            app,
            ProgressEvent {
                files_done,
                files_total,
                ..ProgressEvent::new(key, Phase::Staging)
            },
        );
    };
    progress(0);
    // Owned values only: the stream is held across awaits in a `Send`
    // command future.
    let (target, staging, cancel) = (target.to_path_buf(), staging.to_path_buf(), cancel.clone());
    let mut results = stream::iter(keep.to_vec())
        .map(move |file| {
            let (target, staging, cancel) = (target.clone(), staging.clone(), cancel.clone());
            async move {
                if cancel.is_cancelled() {
                    return Err(AppError::Cancelled);
                }
                let src = join_safe(&target, &file.path)?;
                let dst = join_safe(&staging, &file.path)?;
                if let Err(e) = link_or_copy(src, dst.clone()).await {
                    log::warn!("re-downloading {} ({e})", file.path);
                    return Ok(Some(file));
                }
                if is_staged(&dst, &file).await {
                    return Ok(None);
                }
                log::warn!(
                    "{} does not match its recorded hash; re-downloading",
                    file.path
                );
                // Unlink only the staging name (the installed file is untouched).
                let _ = tokio::fs::remove_file(&dst).await;
                Ok(Some(file))
            }
        })
        .buffer_unordered(STAGE_CONCURRENCY);
    let mut refetch = Vec::new();
    let mut done = 0u64;
    let mut last = Instant::now();
    while let Some(result) = results.next().await {
        if let Some(file) = result? {
            refetch.push(file);
        }
        done += 1;
        if last.elapsed() >= TICK || done == files_total {
            progress(done);
            last = Instant::now();
        }
    }
    Ok(refetch)
}

/// Install, update (delta) or repair a pack. Progress arrives as
/// `content://progress` events; the final event has phase done/failed/cancelled.
#[tauri::command]
pub async fn install_content_pack(
    app: AppHandle,
    state: State<'_, AppState>,
    key: String,
    mode: Option<InstallMode>,
) -> AppResult<InstallReport> {
    if !is_valid_key(&key) {
        return Err(AppError::invalid("invalid pack key"));
    }
    let guard = state.begin_job(&job_key(&key))?;
    let mode = mode.unwrap_or_default();
    log::info!("content {key}: {mode:?} started");
    let result = run_install(&app, &state, &key, mode, &guard.token).await;
    let mut done = ProgressEvent::new(&key, Phase::Done);
    match &result {
        Ok(report) => {
            log::info!(
                "content {key}: {} ({} files / {} bytes downloaded, {} reused)",
                report.version,
                report.downloaded_files,
                report.downloaded_bytes,
                report.reused_files
            );
            done.bytes_done = report.downloaded_bytes;
            done.bytes_total = report.downloaded_bytes;
        }
        Err(AppError::Cancelled) => {
            log::info!("content {key}: cancelled");
            done.phase = Phase::Cancelled;
        }
        Err(e) => {
            log::error!("content {key}: {e}");
            done.phase = Phase::Failed;
            done.message = Some(e.to_string());
        }
    }
    emit(&app, done);
    result
}

#[tauri::command]
pub fn cancel_content_operation(state: State<'_, AppState>, key: String) -> bool {
    state.cancel_job(&job_key(&key))
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VerifyReport {
    pub key: String,
    pub ok: bool,
    pub checked: u64,
    pub missing: Vec<String>,
    pub corrupted: Vec<String>,
    pub extra: Vec<String>,
}

/// Read-only integrity check of an installed pack against the server manifest.
/// Like installs, it always ends with a done / failed / cancelled event.
#[tauri::command]
pub async fn verify_content_pack(
    app: AppHandle,
    state: State<'_, AppState>,
    key: String,
) -> AppResult<VerifyReport> {
    if !is_valid_key(&key) {
        return Err(AppError::invalid("invalid pack key"));
    }
    let guard = state.begin_job(&job_key(&key))?;
    let result = run_verify(&app, &state, &key, &guard.token).await;
    let mut last = ProgressEvent::new(&key, Phase::Done);
    match &result {
        Ok(_) => {}
        Err(AppError::Cancelled) => last.phase = Phase::Cancelled,
        Err(e) => {
            log::warn!("content {key}: verify failed: {e}");
            last.phase = Phase::Failed;
            last.message = Some(e.to_string());
        }
    }
    emit(&app, last);
    result
}

async fn run_verify(
    app: &AppHandle,
    state: &AppState,
    key: &str,
    cancel: &CancellationToken,
) -> AppResult<VerifyReport> {
    emit(app, ProgressEvent::new(key, Phase::Fetching));
    let manifest = fetch_manifest(state, key).await?;
    let tf2 = state.tf2().await?;
    let paths = PackPaths::new(&tf2, key);
    paths.recover().await?;
    let (target, _) = paths.current();
    if !target.is_dir() {
        return Err(AppError::NotFound(format!("pack {key} is not installed")));
    }
    let mut report = VerifyReport {
        key: key.to_owned(),
        ok: true,
        checked: 0,
        missing: Vec::new(),
        corrupted: Vec::new(),
        extra: Vec::new(),
    };
    let total = manifest.files.len() as u64;
    let bytes_total: u64 = manifest
        .files
        .iter()
        .map(|f| f.size)
        .fold(0, u64::saturating_add);
    let mut bytes_done = 0u64;
    for file in &manifest.files {
        if cancel.is_cancelled() {
            return Err(AppError::Cancelled);
        }
        let path = join_safe(target, &file.path)?;
        match download::hash_file(path).await {
            Ok((sha, size)) if sha == file.sha256 && size == file.size => {}
            Ok(_) => report.corrupted.push(file.path.clone()),
            Err(_) => report.missing.push(file.path.clone()),
        }
        report.checked += 1;
        bytes_done = bytes_done.saturating_add(file.size);
        emit(
            app,
            ProgressEvent {
                bytes_done,
                bytes_total,
                files_done: report.checked,
                files_total: total,
                ..ProgressEvent::new(key, Phase::Verifying)
            },
        );
    }
    let wanted: HashSet<&str> = manifest.files.iter().map(|f| f.path.as_str()).collect();
    report.extra = scan_paths(target.to_path_buf())
        .await?
        .into_iter()
        .filter(|p| !wanted.contains(p.as_str()))
        .collect();
    report.ok = report.missing.is_empty() && report.corrupted.is_empty();
    Ok(report)
}

async fn scan_paths(dir: PathBuf) -> AppResult<Vec<String>> {
    tokio::task::spawn_blocking(move || {
        walkdir::WalkDir::new(&dir)
            .into_iter()
            .filter_map(Result::ok)
            .filter(|e| e.file_type().is_file())
            .filter_map(|e| {
                e.path().strip_prefix(&dir).ok().map(|rel| {
                    rel.components()
                        .map(|c| c.as_os_str().to_string_lossy())
                        .collect::<Vec<_>>()
                        .join("/")
                })
            })
            .filter(|p| p != STATE_FILE)
            .collect()
    })
    .await
    .map_err(AppError::from)
}

#[tauri::command]
pub async fn uninstall_content_pack(state: State<'_, AppState>, key: String) -> AppResult<()> {
    if !is_valid_key(&key) {
        return Err(AppError::invalid("invalid pack key"));
    }
    let _guard = state.begin_job(&job_key(&key))?;
    let tf2 = state.tf2().await?;
    let paths = PackPaths::new(&tf2, &key);
    for dir in [&paths.enabled, &paths.disabled, &paths.staging, &paths.old] {
        remove_dir_if_exists(dir).await?;
    }
    log::info!("content {key}: uninstalled");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn swap_replaces_target_and_cleans_old() {
        let dir = tempfile::tempdir().expect("tempdir");
        let target = dir.path().join("custom/titan-core");
        let staging = dir.path().join("titan_staging/packs/core");
        let old = dir.path().join("titan_staging/packs/core.old");
        std::fs::create_dir_all(&target).expect("mkdir");
        std::fs::write(target.join("old.txt"), "old").expect("write");
        std::fs::create_dir_all(&staging).expect("mkdir");
        std::fs::write(staging.join("new.txt"), "new").expect("write");

        swap_into_place(&staging, &target, &old)
            .await
            .expect("swap");
        assert!(target.join("new.txt").is_file());
        assert!(!target.join("old.txt").exists());
        assert!(!staging.exists());
        assert!(!old.exists());
    }

    #[tokio::test]
    async fn swap_rolls_back_when_staging_is_missing() {
        let dir = tempfile::tempdir().expect("tempdir");
        let target = dir.path().join("custom/titan-core");
        let staging = dir.path().join("titan_staging/packs/core");
        let old = dir.path().join("titan_staging/packs/core.old");
        std::fs::create_dir_all(&target).expect("mkdir");
        std::fs::write(target.join("keep.txt"), "installed").expect("write");

        let err = swap_into_place(&staging, &target, &old)
            .await
            .expect_err("no staging");
        assert!(
            err.to_string().contains("core"),
            "error names the path: {err}"
        );
        assert_eq!(
            std::fs::read_to_string(target.join("keep.txt")).expect("restored"),
            "installed"
        );
        assert!(!old.exists());
    }

    #[tokio::test]
    async fn recovers_an_interrupted_swap() {
        let dir = tempfile::tempdir().expect("tempdir");
        let tf = dir.path().join("tf");
        std::fs::create_dir_all(tf.join("custom")).expect("mkdir");
        let tf2 = Tf2Install {
            game_dir: dir.path().to_path_buf(),
            custom_dir: tf.join("custom"),
            tf_dir: tf.clone(),
            patch_version: None,
            source: "manual",
        };
        let paths = PackPaths::new(&tf2, "core");
        assert!(paths.staging.starts_with(tf.join("titan_staging/packs")));
        // Crash between `target → old` and `staging → target`.
        std::fs::create_dir_all(&paths.old).expect("mkdir");
        std::fs::write(paths.old.join("a.vtf"), "good").expect("write");
        paths.recover().await.expect("recover");
        assert_eq!(
            std::fs::read_to_string(paths.enabled.join("a.vtf")).expect("read"),
            "good"
        );
        assert!(!paths.old.exists());
        // Nothing to do when the pack is in place.
        paths.recover().await.expect("noop");
        assert!(paths.enabled.is_dir());
    }

    #[tokio::test]
    async fn scan_disk_honours_cancel_and_reports_progress() {
        let dir = tempfile::tempdir().expect("tempdir");
        for name in ["a", "b", "c"] {
            std::fs::write(dir.path().join(name), name).expect("write");
        }
        let seen = Arc::new(std::sync::Mutex::new(Vec::new()));
        let log = Arc::clone(&seen);
        let files = scan_disk(
            dir.path().to_path_buf(),
            CancellationToken::new(),
            move |d, t| {
                log.lock().expect("lock").push((d, t));
            },
        )
        .await
        .expect("scan");
        assert_eq!(files.len(), 3);
        assert_eq!(seen.lock().expect("lock").last(), Some(&(3, 3)));

        let cancelled = CancellationToken::new();
        cancelled.cancel();
        let result = scan_disk(dir.path().to_path_buf(), cancelled, |_, _| {}).await;
        assert!(matches!(result, Err(AppError::Cancelled)));
    }

    #[tokio::test]
    async fn detects_hard_link_support() {
        let dir = tempfile::tempdir().expect("tempdir");
        assert!(hard_links_supported(dir.path().to_path_buf()).await);
        assert!(!hard_links_supported(dir.path().join("missing")).await);
        assert_eq!(
            std::fs::read_dir(dir.path()).expect("read").count(),
            0,
            "probe cleaned up"
        );
    }

    #[tokio::test]
    async fn prune_and_scan() {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = dir.path().to_path_buf();
        std::fs::create_dir_all(root.join("a/b")).expect("mkdir");
        std::fs::write(root.join("a/b/keep.vtf"), "x").expect("write");
        std::fs::write(root.join("a/b/stale.vtf.part"), "x").expect("write");
        std::fs::create_dir_all(root.join("empty/dir")).expect("mkdir");
        prune(root.clone(), HashSet::from(["a/b/keep.vtf".to_owned()]))
            .await
            .expect("prune");
        assert!(root.join("a/b/keep.vtf").exists());
        assert!(!root.join("a/b/stale.vtf.part").exists());
        assert!(!root.join("empty").exists());
        let scanned = scan_disk(root.clone(), CancellationToken::new(), |_, _| {})
            .await
            .expect("scan");
        assert_eq!(scanned.len(), 1);
        assert_eq!(scanned[0].path, "a/b/keep.vtf");
    }
}
