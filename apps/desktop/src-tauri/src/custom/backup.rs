//! Zip backup / restore of `tf/custom` (+ `tf/custom_disabled`).

use std::fs::File;
use std::io::{BufReader, BufWriter, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use zip::write::SimpleFileOptions;
use zip::CompressionMethod;

use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::tf2::{Tf2Install, CUSTOM_DIR, DISABLED_DIR};

pub const EVENT_BACKUP: &str = "custom://backup";
const MARKER: &str = "titan-backup.json";
/// Already-compressed formats are stored, everything else deflated.
const STORED_EXTENSIONS: [&str; 7] = ["vpk", "vtf", "mp3", "ogg", "bsp", "zip", "bz2"];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupProgress {
    pub files_done: u64,
    pub files_total: u64,
    pub restoring: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    pub path: PathBuf,
    pub name: String,
    pub size: u64,
    pub created: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreReport {
    pub files: u64,
    /// Where the previous folders were moved (kept for safety).
    pub previous: Option<PathBuf>,
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or_default()
}

fn backups_dir(app: &AppHandle) -> AppResult<PathBuf> {
    Ok(app.path().app_data_dir()?.join("backups"))
}

fn collect(tf_dir: &Path, include_titan: bool) -> Vec<(PathBuf, String)> {
    let mut out = Vec::new();
    for top in [CUSTOM_DIR, DISABLED_DIR] {
        let root = tf_dir.join(top);
        for entry in walkdir::WalkDir::new(&root)
            .follow_links(false)
            .into_iter()
            .filter_entry(|e| {
                include_titan
                    || e.depth() != 1
                    || !e
                        .file_name()
                        .to_string_lossy()
                        .starts_with(crate::content::manifest::PACK_PREFIX)
            })
            .filter_map(Result::ok)
        {
            if !entry.file_type().is_file() {
                continue;
            }
            if let Ok(rel) = entry.path().strip_prefix(tf_dir) {
                let name = rel
                    .components()
                    .map(|c| c.as_os_str().to_string_lossy())
                    .collect::<Vec<_>>()
                    .join("/");
                out.push((entry.path().to_path_buf(), name));
            }
        }
    }
    out
}

fn write_zip(
    tf2: &Tf2Install,
    dest: &Path,
    include_titan: bool,
    progress: impl Fn(u64, u64),
) -> AppResult<u64> {
    let files = collect(&tf2.tf_dir, include_titan);
    let total = files.len() as u64;
    let tmp = dest.with_extension("zip.tmp");
    let mut zip = zip::ZipWriter::new(BufWriter::new(File::create(&tmp)?));
    let marker = serde_json::json!({
        "app": "titan-desktop",
        "version": env!("CARGO_PKG_VERSION"),
        "createdAt": now_secs(),
        "files": total,
        "includesTitanPacks": include_titan,
    });
    zip.start_file(MARKER, SimpleFileOptions::default())?;
    zip.write_all(&serde_json::to_vec_pretty(&marker)?)?;
    for (i, (path, name)) in files.iter().enumerate() {
        let ext = Path::new(name)
            .extension()
            .map(|e| e.to_string_lossy().to_ascii_lowercase())
            .unwrap_or_default();
        let method = if STORED_EXTENSIONS.contains(&ext.as_str()) {
            CompressionMethod::Stored
        } else {
            CompressionMethod::Deflated
        };
        let options = SimpleFileOptions::default()
            .compression_method(method)
            .large_file(
                std::fs::metadata(path)
                    .map(|m| m.len() >= u64::from(u32::MAX))
                    .unwrap_or(false),
            );
        zip.start_file(name.as_str(), options)?;
        std::io::copy(&mut BufReader::new(File::open(path)?), &mut zip)?;
        if i % 25 == 0 {
            progress(i as u64, total);
        }
    }
    zip.finish()?.flush()?;
    std::fs::rename(&tmp, dest)?;
    progress(total, total);
    Ok(total)
}

/// Writes a zip of the custom folders. `dest` defaults to the app's backups
/// folder. Titan packs are skipped unless `includeTitanPacks` (re-downloadable).
#[tauri::command]
pub async fn backup_custom_folder(
    app: AppHandle,
    state: State<'_, AppState>,
    dest: Option<PathBuf>,
    include_titan_packs: Option<bool>,
) -> AppResult<BackupInfo> {
    let tf2 = state.tf2().await?;
    let _guard = state.begin_job(crate::state::JOB_BACKUP)?;
    let dest = match dest {
        Some(path)
            if path
                .extension()
                .is_some_and(|e| e.eq_ignore_ascii_case("zip")) =>
        {
            path
        }
        Some(_) => return Err(AppError::invalid("backup file must end with .zip")),
        None => backups_dir(&app)?.join(format!("custom-{}.zip", now_secs())),
    };
    if let Some(parent) = dest.parent() {
        tokio::fs::create_dir_all(parent).await?;
    }
    let include = include_titan_packs.unwrap_or(false);
    let emitter = app.clone();
    let path = dest.clone();
    tokio::task::spawn_blocking(move || {
        write_zip(&tf2, &path, include, |files_done, files_total| {
            let _ = emitter.emit(
                EVENT_BACKUP,
                BackupProgress {
                    files_done,
                    files_total,
                    restoring: false,
                },
            );
        })
    })
    .await??;
    let size = tokio::fs::metadata(&dest).await?.len();
    log::info!("backup written to {}", dest.display());
    Ok(BackupInfo {
        name: dest
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default(),
        path: dest,
        size,
        created: now_secs(),
    })
}

#[tauri::command]
pub async fn list_backups(app: AppHandle) -> AppResult<Vec<BackupInfo>> {
    let dir = backups_dir(&app)?;
    let mut out = Vec::new();
    let Ok(mut read) = tokio::fs::read_dir(&dir).await else {
        return Ok(out);
    };
    while let Ok(Some(entry)) = read.next_entry().await {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !name.ends_with(".zip") {
            continue;
        }
        let Ok(meta) = entry.metadata().await else {
            continue;
        };
        out.push(BackupInfo {
            path: entry.path(),
            name,
            size: meta.len(),
            created: meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs())
                .unwrap_or_default(),
        });
    }
    out.sort_by_key(|b| std::cmp::Reverse(b.created));
    Ok(out)
}

/// Limits for restoring untrusted zips (zip bombs, absurd archives).
const MAX_ENTRIES: usize = 200_000;
const MAX_MARKER_BYTES: u64 = 64 * 1024;
/// Entries above this size may expand at most `MAX_RATIO`× their compressed size.
const RATIO_MIN_SIZE: u64 = 1024 * 1024;
const MAX_RATIO: u64 = 200;
/// Free space kept in reserve on top of the extracted size.
const RESTORE_MARGIN: u64 = 64 * 1024 * 1024;
/// Newest `pre-restore/<ts>` folders kept; older ones are deleted.
const KEEP_PRE_RESTORE: usize = 3;

#[derive(Debug, serde::Deserialize)]
struct Marker {
    app: String,
}

/// Removes a staging folder on drop unless disarmed (every error path).
struct DirGuard {
    path: PathBuf,
    armed: bool,
}

impl Drop for DirGuard {
    fn drop(&mut self) {
        if self.armed {
            if let Err(e) = crate::fsutil::remove_dir_if_exists(&self.path) {
                log::warn!("could not clean up {}: {e}", self.path.display());
            }
        }
    }
}

/// Creates `root/<ts>` (or `root/<ts>-<n>` when taken).
fn unique_dir(root: &Path, ts: u64) -> AppResult<PathBuf> {
    std::fs::create_dir_all(root)?;
    for n in 0..1000 {
        let name = if n == 0 {
            ts.to_string()
        } else {
            format!("{ts}-{n}")
        };
        let path = root.join(name);
        match std::fs::create_dir(&path) {
            Ok(()) => return Ok(path),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(e.into()),
        }
    }
    Err(AppError::AlreadyExists(root.display().to_string()))
}

/// `custom/titan-<key>` / `custom_disabled/titan-<key>` → lowercase folder name.
fn titan_pack_dir(name: &str) -> Option<String> {
    let lower = name.to_ascii_lowercase();
    lower
        .strip_prefix(crate::content::manifest::PACK_PREFIX)
        .is_some_and(crate::content::manifest::is_valid_key)
        .then_some(lower)
}

/// An entry's name for messages (zip 9 reports undecodable names as errors).
fn entry_name<R: std::io::Read>(file: &zip::read::ZipFile<'_, R>) -> String {
    file.name()
        .map(std::borrow::Cow::into_owned)
        .unwrap_or_else(|_| String::from_utf8_lossy(file.name_raw()).into_owned())
}

fn is_marker<R: std::io::Read>(file: &zip::read::ZipFile<'_, R>) -> bool {
    file.name().is_ok_and(|name| name == MARKER)
}

/// Archive path components as plain names, or None when unsafe.
fn entry_components<R: std::io::Read>(file: &zip::read::ZipFile<'_, R>) -> Option<Vec<String>> {
    let rel = file.enclosed_name()?;
    let mut out = Vec::new();
    for component in rel.components() {
        let std::path::Component::Normal(part) = component else {
            return None;
        };
        let part = part.to_str()?;
        if !crate::tf2::is_plain_name(part) {
            return None;
        }
        out.push(part.to_owned());
    }
    let top_ok = matches!(
        out.first().map(String::as_str),
        Some(CUSTOM_DIR | DISABLED_DIR)
    );
    top_ok.then_some(out)
}

/// A Titan pack's state file: never restored, so a backup can't make
/// foreign files look like verified Titan content (packs re-verify instead).
fn is_pack_state(parts: &[String]) -> bool {
    parts.len() == 3
        && titan_pack_dir(&parts[1]).is_some()
        && parts[2].eq_ignore_ascii_case(crate::content::manifest::STATE_FILE)
}

struct Validated {
    total_size: u64,
    /// Titan pack folders present in the backup (lowercase).
    packs: std::collections::HashSet<String>,
}

fn validate_archive<R: std::io::Read + std::io::Seek>(
    archive: &mut zip::ZipArchive<R>,
) -> AppResult<Validated> {
    if archive.len() > MAX_ENTRIES {
        return Err(AppError::invalid(format!(
            "backup has more than {MAX_ENTRIES} entries"
        )));
    }
    let marker: Marker = {
        let file = archive.by_name(MARKER).map_err(|_| {
            AppError::invalid("not a Titan Desktop backup (titan-backup.json is missing)")
        })?;
        let mut bytes = Vec::new();
        std::io::Read::read_to_end(&mut std::io::Read::take(file, MAX_MARKER_BYTES), &mut bytes)?;
        serde_json::from_slice(&bytes)
            .map_err(|_| AppError::invalid("titan-backup.json is invalid"))?
    };
    if marker.app != "titan-desktop" {
        return Err(AppError::invalid("not a Titan Desktop backup"));
    }
    let mut total_size = 0u64;
    let mut found_custom = false;
    let mut packs = std::collections::HashSet::new();
    for i in 0..archive.len() {
        let file = archive.by_index_raw(i)?;
        if is_marker(&file) {
            continue;
        }
        // Directory entries are checked too: nothing outside custom/ and
        // custom_disabled/ is accepted.
        let parts =
            entry_components(&file).ok_or_else(|| AppError::UnsafePath(entry_name(&file)))?;
        if let Some(pack) = parts.get(1).and_then(|p| titan_pack_dir(p)) {
            packs.insert(pack);
        }
        if file.is_dir() || is_pack_state(&parts) {
            continue;
        }
        if parts.len() < 2 {
            return Err(AppError::UnsafePath(entry_name(&file)));
        }
        found_custom |= parts[0] == CUSTOM_DIR;
        let size = file.size();
        if size > RATIO_MIN_SIZE && size / file.compressed_size().max(1) > MAX_RATIO {
            return Err(AppError::invalid(format!(
                "{} has a suspicious compression ratio",
                entry_name(&file)
            )));
        }
        total_size = total_size
            .checked_add(size)
            .ok_or_else(|| AppError::invalid("backup sizes overflow"))?;
    }
    if !found_custom {
        return Err(AppError::invalid("backup contains no custom files"));
    }
    Ok(Validated { total_size, packs })
}

/// Performs `moves` in order; on failure undoes the completed ones (newest
/// first). Returns the original error, plus whether the rollback succeeded.
fn apply_moves(moves: &[(PathBuf, PathBuf)]) -> Result<(), (AppError, bool)> {
    let mut done: Vec<&(PathBuf, PathBuf)> = Vec::new();
    for step in moves {
        let (from, to) = step;
        if let Err(e) = crate::fsutil::rename_retry(from, to) {
            let mut rolled_back = true;
            for (from, to) in done.iter().rev() {
                if let Err(undo) = crate::fsutil::rename_retry(to, from) {
                    log::error!("restore rollback failed: {undo}");
                    rolled_back = false;
                }
            }
            return Err((e, rolled_back));
        }
        done.push(step);
    }
    Ok(())
}

/// Deletes all but the newest `keep` folders in `root`.
fn prune_old_dirs(root: &Path, keep: usize) {
    let Ok(read) = std::fs::read_dir(root) else {
        return;
    };
    let mut dirs: Vec<(SystemTime, PathBuf)> = read
        .filter_map(Result::ok)
        .filter(|e| e.path().is_dir())
        .map(|e| {
            let modified = e
                .metadata()
                .and_then(|m| m.modified())
                .unwrap_or(UNIX_EPOCH);
            (modified, e.path())
        })
        .collect();
    dirs.sort_by_key(|d| std::cmp::Reverse(d.0));
    for (_, dir) in dirs.into_iter().skip(keep) {
        if let Err(e) = crate::fsutil::remove_dir_if_exists(&dir) {
            log::warn!("could not prune {}: {e}", dir.display());
        }
    }
}

/// Restores a backup:
/// 1. validates every entry (marker required, only `custom/` and
///    `custom_disabled/`, plain names, size/ratio limits) and the free space;
/// 2. extracts into `tf/titan_staging/restore/<ts>`, never writing more than
///    each entry declares (zip bombs abort; the folder is removed on error);
/// 3. carries installed Titan packs the backup doesn't contain over into the
///    restored tree, then swaps folders in with rollback on failure.
///
/// The replaced folders are kept in `tf/titan_staging/pre-restore/<ts>` (the
/// newest few are retained).
fn restore_blocking(
    tf2: &Tf2Install,
    zip_path: &Path,
    progress: impl Fn(u64, u64),
) -> AppResult<RestoreReport> {
    let mut archive = zip::ZipArchive::new(BufReader::new(File::open(zip_path)?))?;
    let validated = validate_archive(&mut archive)?;
    std::fs::create_dir_all(tf2.staging_dir())?;
    let available = fs4::available_space(tf2.staging_dir())?;
    let needed = validated.total_size.saturating_add(RESTORE_MARGIN);
    if needed > available {
        return Err(AppError::DiskSpace { needed, available });
    }

    let ts = now_secs();
    let mut staging = DirGuard {
        path: unique_dir(&tf2.restore_staging_dir(), ts)?,
        armed: true,
    };
    let total = archive.len() as u64;
    let mut files = 0u64;
    let mut written = 0u64;
    for i in 0..archive.len() {
        let mut file = archive.by_index(i)?;
        if is_marker(&file) {
            continue;
        }
        let parts =
            entry_components(&file).ok_or_else(|| AppError::UnsafePath(entry_name(&file)))?;
        if is_pack_state(&parts) {
            continue;
        }
        let out = parts
            .iter()
            .fold(staging.path.clone(), |acc, p| acc.join(p));
        if file.is_dir() {
            std::fs::create_dir_all(&out)?;
            continue;
        }
        if let Some(parent) = out.parent() {
            std::fs::create_dir_all(parent)?;
        }
        // The declared size is attacker-controlled: read at most one byte more
        // than declared. zip 9 also stops at the declared size itself
        // (InvalidData); both mean the entry lies about its size.
        let declared = file.size();
        let mut writer = BufWriter::new(File::create(&out)?);
        let copied = match std::io::copy(
            &mut std::io::Read::take(&mut file, declared.saturating_add(1)),
            &mut writer,
        ) {
            Ok(copied) => copied,
            Err(e) if e.kind() == std::io::ErrorKind::InvalidData => u64::MAX,
            Err(e) => return Err(e.into()),
        };
        if copied != declared {
            return Err(AppError::invalid(format!(
                "{} does not match its declared size",
                entry_name(&file)
            )));
        }
        written += copied;
        if written > validated.total_size {
            return Err(AppError::invalid("backup is larger than declared"));
        }
        writer.flush()?;
        files += 1;
        if i % 25 == 0 {
            progress(i as u64, total);
        }
    }

    let previous = unique_dir(&tf2.pre_restore_dir(), ts)?;
    let mut moves: Vec<(PathBuf, PathBuf)> = Vec::new();
    // Keep installed Titan packs (backups skip them by default): move them
    // into the restored tree so they stay installed.
    for top in [CUSTOM_DIR, DISABLED_DIR] {
        let Ok(read) = std::fs::read_dir(tf2.tf_dir.join(top)) else {
            continue;
        };
        for entry in read.filter_map(Result::ok) {
            let name = entry.file_name().to_string_lossy().into_owned();
            let carry = entry.path().is_dir()
                && titan_pack_dir(&name).is_some_and(|p| !validated.packs.contains(&p));
            if carry {
                std::fs::create_dir_all(staging.path.join(top))?;
                moves.push((entry.path(), staging.path.join(top).join(&name)));
            }
        }
    }
    let mut moved_previous = false;
    for top in [CUSTOM_DIR, DISABLED_DIR] {
        let current = tf2.tf_dir.join(top);
        if current.exists() {
            moves.push((current.clone(), previous.join(top)));
            moved_previous = true;
        }
        let restored = staging.path.join(top);
        if restored.exists() {
            moves.push((restored, current));
        }
    }
    if let Err((e, rolled_back)) = apply_moves(&moves) {
        let _ = std::fs::remove_dir(&previous);
        if rolled_back {
            return Err(AppError::invalid(format!(
                "restore failed, nothing was changed: {e}"
            )));
        }
        staging.armed = false;
        return Err(AppError::invalid(format!(
            "restore failed and could not be fully undone ({e}). Your previous folders are in {}, the backup was extracted to {}",
            previous.display(),
            staging.path.display()
        )));
    }
    std::fs::create_dir_all(&tf2.custom_dir)?;
    drop(staging);
    if !moved_previous {
        let _ = std::fs::remove_dir(&previous);
    }
    prune_old_dirs(&tf2.pre_restore_dir(), KEEP_PRE_RESTORE);
    progress(total, total);
    Ok(RestoreReport {
        files,
        previous: moved_previous.then_some(previous),
    })
}

#[tauri::command]
pub async fn restore_custom_backup(
    app: AppHandle,
    state: State<'_, AppState>,
    path: PathBuf,
) -> AppResult<RestoreReport> {
    let tf2 = state.tf2().await?;
    let _guard = state.begin_job(crate::state::JOB_BACKUP)?;
    let emitter = app.clone();
    let report = tokio::task::spawn_blocking(move || {
        restore_blocking(&tf2, &path, |files_done, files_total| {
            let _ = emitter.emit(
                EVENT_BACKUP,
                BackupProgress {
                    files_done,
                    files_total,
                    restoring: true,
                },
            );
        })
    })
    .await??;
    log::info!("restored {} files", report.files);
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fake_tf2(root: &Path) -> Tf2Install {
        let tf = root.join("tf");
        std::fs::create_dir_all(tf.join("custom")).expect("mkdir");
        Tf2Install {
            game_dir: root.to_path_buf(),
            custom_dir: tf.join("custom"),
            tf_dir: tf,
            patch_version: None,
            source: "manual",
        }
    }

    fn marker() -> Vec<u8> {
        br#"{"app":"titan-desktop","version":"0.1.0","createdAt":0,"files":1}"#.to_vec()
    }

    /// (name, data); `None` data = directory entry.
    type Entry<'a> = (&'a str, Option<&'a [u8]>);

    /// Builds a zip from entries.
    fn make_zip(path: &Path, entries: &[Entry<'_>]) {
        let mut zip = zip::ZipWriter::new(File::create(path).expect("create"));
        for (name, data) in entries {
            match data {
                Some(data) => {
                    zip.start_file(*name, SimpleFileOptions::default())
                        .expect("start");
                    zip.write_all(data).expect("write");
                }
                None => zip
                    .add_directory(*name, SimpleFileOptions::default())
                    .expect("dir"),
            }
        }
        zip.finish().expect("finish");
    }

    fn staging_is_clean(tf2: &Tf2Install) -> bool {
        std::fs::read_dir(tf2.restore_staging_dir()).map_or(true, |mut d| d.next().is_none())
    }

    #[test]
    fn backup_and_restore_roundtrip_keeps_titan_packs() {
        let dir = tempfile::tempdir().expect("tempdir");
        let tf2 = fake_tf2(dir.path());
        std::fs::create_dir_all(tf2.custom_dir.join("hud/resource")).expect("mkdir");
        std::fs::write(tf2.custom_dir.join("hud/resource/a.res"), "A").expect("write");
        std::fs::create_dir_all(tf2.custom_dir.join("titan-core")).expect("mkdir");
        std::fs::write(tf2.custom_dir.join("titan-core/big.vtf"), "B").expect("write");
        std::fs::create_dir_all(tf2.disabled_dir().join("old")).expect("mkdir");
        std::fs::write(tf2.disabled_dir().join("old/x.cfg"), "X").expect("write");

        let zip = dir.path().join("b.zip");
        let n = write_zip(&tf2, &zip, false, |_, _| {}).expect("zip");
        assert_eq!(n, 2, "titan packs are skipped");

        std::fs::write(tf2.custom_dir.join("hud/resource/a.res"), "CHANGED").expect("write");
        std::fs::create_dir_all(tf2.disabled_dir().join("titan-maps")).expect("mkdir");
        std::fs::write(tf2.disabled_dir().join("titan-maps/m.bsp"), "M").expect("write");
        let report = restore_blocking(&tf2, &zip, |_, _| {}).expect("restore");
        assert_eq!(report.files, 2);
        assert_eq!(
            std::fs::read_to_string(tf2.custom_dir.join("hud/resource/a.res")).expect("read"),
            "A"
        );
        assert!(tf2.disabled_dir().join("old/x.cfg").is_file());
        // Installed packs stay where they were.
        assert!(tf2.custom_dir.join("titan-core/big.vtf").is_file());
        assert!(tf2.disabled_dir().join("titan-maps/m.bsp").is_file());
        let previous = report.previous.expect("previous kept");
        assert!(previous.starts_with(tf2.pre_restore_dir()));
        assert_eq!(
            std::fs::read_to_string(previous.join("custom/hud/resource/a.res")).expect("read"),
            "CHANGED"
        );
        assert!(!previous.join("custom/titan-core").exists());
        assert!(staging_is_clean(&tf2));
    }

    #[test]
    fn rejects_zip_slip_and_foreign_entries() {
        let dir = tempfile::tempdir().expect("tempdir");
        let tf2 = fake_tf2(dir.path());
        let m = marker();
        let ok: Entry<'_> = ("custom/hud/a.res", Some(b"x"));
        let cases: [Vec<Entry<'_>>; 5] = [
            vec![(MARKER, Some(&m)), ok, ("../evil.txt", Some(b"x"))],
            vec![(MARKER, Some(&m)), ok, ("bin/evil.dll", Some(b"x"))],
            // Directory entries are validated too.
            vec![(MARKER, Some(&m)), ok, ("bin/", None)],
            vec![(MARKER, Some(&m)), ok, ("custom/con/a.txt", Some(b"x"))],
            vec![(MARKER, Some(&m)), ok, ("custom/hud./a.txt", Some(b"x"))],
        ];
        for entries in cases {
            let zip_path = dir.path().join("bad.zip");
            make_zip(&zip_path, &entries);
            let result = restore_blocking(&tf2, &zip_path, |_, _| {});
            assert!(
                matches!(result, Err(AppError::UnsafePath(_))),
                "{entries:?}: {result:?}"
            );
        }
    }

    #[test]
    fn rejects_archives_without_marker_or_custom_files() {
        let dir = tempfile::tempdir().expect("tempdir");
        let tf2 = fake_tf2(dir.path());
        std::fs::write(tf2.custom_dir.join("keep.cfg"), "k").expect("write");
        let m = marker();
        let cases: [Vec<Entry<'_>>; 4] = [
            vec![("custom/hud/a.res", Some(b"x"))],
            vec![
                (MARKER, Some(b"{\"app\":\"other\"}")),
                ("custom/hud/a.res", Some(b"x")),
            ],
            vec![(MARKER, Some(&m)), ("custom_disabled/x.cfg", Some(b"x"))],
            vec![(MARKER, Some(&m)), ("custom/", None), ("custom/hud/", None)],
        ];
        for entries in cases {
            let zip_path = dir.path().join("bad.zip");
            make_zip(&zip_path, &entries);
            let result = restore_blocking(&tf2, &zip_path, |_, _| {});
            assert!(
                matches!(result, Err(AppError::Invalid(_))),
                "{entries:?}: {result:?}"
            );
            assert!(
                tf2.custom_dir.join("keep.cfg").is_file(),
                "custom folder untouched"
            );
        }
    }

    /// Rewrites the uncompressed size of every entry named `name` (local
    /// header + central directory) — what a zip bomb does.
    fn forge_declared_size(bytes: &mut [u8], name: &str, size: u32) {
        let name = name.as_bytes();
        let mut i = 0;
        while i + 46 < bytes.len() {
            let sig = u32::from_le_bytes([bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]]);
            let (name_len_at, size_at, header) = match sig {
                0x0403_4b50 => (26, 22, 30),
                0x0201_4b50 => (28, 24, 46),
                _ => {
                    i += 1;
                    continue;
                }
            };
            let len = usize::from(u16::from_le_bytes([
                bytes[i + name_len_at],
                bytes[i + name_len_at + 1],
            ]));
            if bytes.get(i + header..i + header + len) == Some(name) {
                bytes[i + size_at..i + size_at + 4].copy_from_slice(&size.to_le_bytes());
            }
            i += 4;
        }
    }

    #[test]
    fn zip_bomb_is_capped_and_cleaned_up() {
        let dir = tempfile::tempdir().expect("tempdir");
        let tf2 = fake_tf2(dir.path());
        std::fs::write(tf2.custom_dir.join("keep.cfg"), "k").expect("write");
        let zip_path = dir.path().join("bomb.zip");
        let zeros = vec![0u8; 4 * 1024 * 1024];
        let mut zip = zip::ZipWriter::new(File::create(&zip_path).expect("create"));
        zip.start_file(MARKER, SimpleFileOptions::default())
            .expect("start");
        zip.write_all(&marker()).expect("write");
        zip.start_file(
            "custom/hud/a.res",
            SimpleFileOptions::default().compression_method(CompressionMethod::Deflated),
        )
        .expect("start");
        zip.write_all(&zeros).expect("write");
        zip.finish().expect("finish");

        // Honest sizes: the compression ratio alone is rejected.
        let result = restore_blocking(&tf2, &zip_path, |_, _| {});
        assert!(
            matches!(result, Err(AppError::Invalid(ref m)) if m.contains("ratio")),
            "{result:?}"
        );

        // Declared as 1 byte: extraction stops after 2 bytes and cleans up.
        let mut bytes = std::fs::read(&zip_path).expect("read");
        forge_declared_size(&mut bytes, "custom/hud/a.res", 1);
        std::fs::write(&zip_path, bytes).expect("write");
        let result = restore_blocking(&tf2, &zip_path, |_, _| {});
        assert!(
            matches!(result, Err(AppError::Invalid(ref m)) if m.contains("declared")),
            "{result:?}"
        );
        assert!(staging_is_clean(&tf2), "staging folder removed on error");
        assert!(
            tf2.custom_dir.join("keep.cfg").is_file(),
            "custom folder untouched"
        );
    }

    #[test]
    fn restore_skips_titan_pack_state_files() {
        let dir = tempfile::tempdir().expect("tempdir");
        let tf2 = fake_tf2(dir.path());
        let zip_path = dir.path().join("b.zip");
        let m = marker();
        make_zip(
            &zip_path,
            &[
                (MARKER, Some(&m)),
                ("custom/titan-core/.titan-pack.json", Some(b"{}")),
                ("custom/titan-core/materials/a.vtf", Some(b"forged")),
            ],
        );
        restore_blocking(&tf2, &zip_path, |_, _| {}).expect("restore");
        assert!(tf2.custom_dir.join("titan-core/materials/a.vtf").is_file());
        assert!(!tf2.custom_dir.join("titan-core/.titan-pack.json").exists());
    }

    #[test]
    fn failed_moves_are_rolled_back() {
        let dir = tempfile::tempdir().expect("tempdir");
        let a = dir.path().join("a");
        let b = dir.path().join("b");
        std::fs::create_dir(&a).expect("mkdir");
        let moves = vec![
            (a.clone(), b.clone()),
            (dir.path().join("missing"), dir.path().join("c")),
        ];
        let (err, rolled_back) = apply_moves(&moves).expect_err("second move fails");
        assert!(rolled_back, "{err}");
        assert!(a.is_dir() && !b.exists());
    }

    #[test]
    fn prunes_old_pre_restore_folders() {
        let dir = tempfile::tempdir().expect("tempdir");
        for ts in 0..5 {
            let path = unique_dir(dir.path(), 100).expect("dir");
            let time = std::time::UNIX_EPOCH + std::time::Duration::from_secs(1_000 + ts);
            crate::fsutil::set_dir_modified(&path, time).expect("mtime");
        }
        prune_old_dirs(dir.path(), 3);
        let mut left: Vec<String> = std::fs::read_dir(dir.path())
            .expect("read")
            .map(|e| e.expect("entry").file_name().to_string_lossy().into_owned())
            .collect();
        left.sort();
        assert_eq!(left, ["100-2", "100-3", "100-4"]);
    }
}
