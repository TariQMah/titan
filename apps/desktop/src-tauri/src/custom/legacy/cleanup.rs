//! Moving old Titan 2 DLC out of the way, and back again.
//!
//! Removal moves the matched entries (with their VPK chunks) into
//! `tf/custom/_titan_backup_<YYYY-MM-DD>/`. TF2 mounts only folders and VPKs
//! directly in `custom/`, so the files one level down are inert in game but
//! stay recoverable. Undo moves everything in that backup folder back into
//! `custom/` and removes the then empty folder. Moves are renames on the same
//! volume; when one fails the earlier ones are moved back, so either all of a
//! cleanup (or undo) happens or none of it.

use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::State;

use super::{find_legacy, LegacyEntry, BACKUP_PREFIX, JOB_LEGACY};
use crate::custom::{entry_files, entry_job_key};
use crate::error::{AppError, AppResult};
use crate::fsutil;
use crate::state::AppState;
use crate::tf2::is_plain_name;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LegacyCleanup {
    /// Where the entries were moved.
    pub backup_dir: PathBuf,
    /// The backup folder's name inside `tf/custom` (what undo takes).
    pub backup_name: String,
    /// Entry names that were moved.
    pub moved: Vec<String>,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LegacyRestore {
    /// Names moved back into `tf/custom` (entries and their VPK chunks).
    pub restored: Vec<String>,
}

/// Civil date (UTC) of a Unix timestamp (H. Hinnant's days-to-civil).
fn utc_date(secs: u64) -> (i64, u32, u32) {
    let z = (secs / 86_400) as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let month = (if mp < 10 { mp + 3 } else { mp - 9 }) as u32;
    let year = yoe + era * 400 + i64::from(month <= 2);
    (year, month, day)
}

/// Creates `custom/_titan_backup_<date>` (or `…-2`, `…-3` when taken).
fn create_backup_dir(custom_dir: &Path, now: u64) -> AppResult<PathBuf> {
    let (y, m, d) = utc_date(now);
    let base = format!("{BACKUP_PREFIX}{y:04}-{m:02}-{d:02}");
    for n in 1..1000 {
        let name = if n == 1 { base.clone() } else { format!("{base}-{n}") };
        let path = custom_dir.join(name);
        match std::fs::create_dir(&path) {
            Ok(()) => return Ok(path),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(fsutil::wrap("cannot create", &path, e)),
        }
    }
    Err(AppError::AlreadyExists(base))
}

/// Renames each `(from, to)` pair in order. When one fails, the ones already
/// done are moved back; the error says so if that failed too (`kept_in`).
fn move_all(pairs: &[(PathBuf, PathBuf)], kept_in: &Path) -> AppResult<()> {
    for (i, (from, to)) in pairs.iter().enumerate() {
        if let Err(e) = fsutil::rename_retry(from, to) {
            let mut restored = true;
            for (back_to, back_from) in pairs[..i].iter().rev() {
                if let Err(undo) = fsutil::rename_retry(back_from, back_to) {
                    log::error!("legacy cleanup: cannot move {} back: {undo}", back_from.display());
                    restored = false;
                }
            }
            if restored {
                return Err(e);
            }
            return Err(AppError::invalid(format!(
                "{e}. Some files could not be moved back; they are in {}",
                kept_in.display()
            )));
        }
    }
    Ok(())
}

/// Moves the requested entries into a new backup folder. Each name must still
/// be detected as legacy DLC right now (the list the player saw may be stale);
/// otherwise nothing is moved.
pub fn move_to_backup(custom_dir: &Path, names: &[String], now: u64) -> AppResult<LegacyCleanup> {
    if names.is_empty() {
        return Err(AppError::invalid("nothing selected"));
    }
    let found = find_legacy(custom_dir);
    let mut picked: Vec<&LegacyEntry> = Vec::new();
    for name in names {
        let entry = found
            .iter()
            .find(|e| &e.name == name)
            .ok_or_else(|| AppError::invalid(format!("{name} is no longer detected as old Titan 2 DLC; refresh and try again")))?;
        if !picked.iter().any(|p| p.name == entry.name) {
            picked.push(entry);
        }
    }
    let mut files: Vec<PathBuf> = Vec::new();
    for entry in &picked {
        files.extend(entry_files(custom_dir, &entry.name)?);
    }

    let backup_dir = create_backup_dir(custom_dir, now)?;
    let pairs: Vec<(PathBuf, PathBuf)> = files
        .iter()
        .filter_map(|file| Some((file.clone(), backup_dir.join(file.file_name()?))))
        .collect();
    if let Err(e) = move_all(&pairs, &backup_dir) {
        let _ = std::fs::remove_dir(&backup_dir);
        return Err(e);
    }
    Ok(LegacyCleanup {
        moved: picked.iter().map(|e| e.name.clone()).collect(),
        size: picked.iter().map(|e| e.size).sum(),
        backup_name: backup_dir
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default(),
        backup_dir,
    })
}

/// Undo: moves everything in `custom/<backup_name>` back into `custom/` and
/// removes the backup folder. Refuses (moving nothing) when the name is not a
/// backup folder or something of the same name is back in `custom/`.
pub fn restore_backup(custom_dir: &Path, backup_name: &str) -> AppResult<LegacyRestore> {
    if !is_plain_name(backup_name) || !backup_name.starts_with(BACKUP_PREFIX) {
        return Err(AppError::UnsafePath(backup_name.to_owned()));
    }
    let backup_dir = custom_dir.join(backup_name);
    let read = std::fs::read_dir(&backup_dir).map_err(|e| fsutil::wrap("cannot read", &backup_dir, e))?;
    let mut names: Vec<String> = read
        .filter_map(Result::ok)
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    if names.is_empty() {
        return Err(AppError::NotFound(format!("nothing to move back in {backup_name}")));
    }
    if let Some(taken) = names.iter().find(|n| custom_dir.join(n).exists()) {
        return Err(AppError::AlreadyExists(format!("{taken} is already in your custom folder")));
    }
    let pairs: Vec<(PathBuf, PathBuf)> = names
        .iter()
        .map(|n| (backup_dir.join(n), custom_dir.join(n)))
        .collect();
    move_all(&pairs, custom_dir)?;
    if let Err(e) = std::fs::remove_dir(&backup_dir) {
        log::warn!("legacy undo: cannot remove {}: {e}", backup_dir.display());
    }
    Ok(LegacyRestore { restored: names })
}

/// Moves the listed legacy entries into `custom/_titan_backup_<date>`.
#[tauri::command]
pub async fn remove_legacy_content(state: State<'_, AppState>, mut names: Vec<String>) -> AppResult<LegacyCleanup> {
    names.sort();
    names.dedup();
    let tf2 = state.tf2().await?;
    let _job = state.begin_job(JOB_LEGACY)?;
    // Also hold each entry's own job so a toggle or delete can't race the move.
    let _entries = names
        .iter()
        .map(|name| state.begin_job(&entry_job_key(name)))
        .collect::<AppResult<Vec<_>>>()?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or_default();
    let result = tokio::task::spawn_blocking(move || move_to_backup(&tf2.custom_dir, &names, now)).await??;
    log::info!(
        "legacy cleanup: moved {} to {}",
        result.moved.join(", "),
        result.backup_dir.display()
    );
    Ok(result)
}

/// Undo of [`remove_legacy_content`]: moves a backup folder's entries back.
#[tauri::command]
pub async fn restore_legacy_content(state: State<'_, AppState>, backup: String) -> AppResult<LegacyRestore> {
    let tf2 = state.tf2().await?;
    let _job = state.begin_job(JOB_LEGACY)?;
    let result = tokio::task::spawn_blocking(move || restore_backup(&tf2.custom_dir, &backup)).await??;
    log::info!("legacy undo: moved {} back", result.restored.join(", "));
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::custom::detect::build_vpk;
    use crate::custom::legacy::tests::{write, T2_EMOTE};

    // 13 Dec 2026 12:00 UTC.
    const NOW: u64 = 1_797_163_200;

    #[test]
    fn moves_matches_into_a_dated_backup_and_leaves_the_rest() {
        let dir = tempfile::tempdir().expect("tempdir");
        let custom = dir.path().join("custom");
        write(&custom.join("Titan DLC").join(T2_EMOTE), b"vmt");
        write(&custom.join("old_dir.vpk"), &build_vpk(1, &[("vtf", "materials/Titan2/Content/Items/emote", "1842_2")]));
        write(&custom.join("old_000.vpk"), b"chunk");
        write(&custom.join("myhud/resource/ui/a.res"), b"hud");
        assert_eq!(utc_date(NOW), (2026, 12, 13));

        let names = vec!["Titan DLC".to_owned(), "old_dir.vpk".to_owned()];
        let report = move_to_backup(&custom, &names, NOW).expect("moved");
        let backup = custom.join("_titan_backup_2026-12-13");
        assert_eq!(report.backup_dir, backup);
        assert_eq!(report.backup_name, "_titan_backup_2026-12-13");
        assert_eq!(report.moved, names);
        assert!(backup.join("Titan DLC").join(T2_EMOTE).is_file());
        assert!(backup.join("old_dir.vpk").is_file());
        assert!(backup.join("old_000.vpk").is_file());
        assert!(!custom.join("Titan DLC").exists());
        assert!(!custom.join("old_000.vpk").exists());
        assert!(custom.join("myhud/resource/ui/a.res").is_file());
        // The backup folder is never detected again.
        assert!(find_legacy(&custom).is_empty());

        // A second cleanup the same day gets its own folder.
        write(&custom.join("Titan-DLC-main").join(T2_EMOTE), b"vmt");
        let again = move_to_backup(&custom, &["Titan-DLC-main".to_owned()], NOW).expect("moved");
        assert_eq!(again.backup_dir, custom.join("_titan_backup_2026-12-13-2"));
    }

    #[test]
    fn refuses_names_that_are_not_legacy_dlc() {
        let dir = tempfile::tempdir().expect("tempdir");
        let custom = dir.path().join("custom");
        write(&custom.join("Titan DLC").join(T2_EMOTE), b"vmt");
        write(&custom.join("myhud/resource/ui/a.res"), b"hud");
        for bad in [vec!["myhud".to_owned()], vec!["Titan DLC".to_owned(), "myhud".to_owned()], vec!["../x".to_owned()], vec![]] {
            assert!(move_to_backup(&custom, &bad, NOW).is_err(), "{bad:?}");
        }
        // Nothing moved, no backup folder left behind.
        assert!(custom.join("Titan DLC").join(T2_EMOTE).is_file());
        assert!(custom.join("myhud/resource/ui/a.res").is_file());
        assert!(!custom.join("_titan_backup_2026-12-13").exists());
    }

    #[test]
    fn undo_moves_everything_back_and_removes_the_backup() {
        let dir = tempfile::tempdir().expect("tempdir");
        let custom = dir.path().join("custom");
        write(&custom.join("Titan DLC").join(T2_EMOTE), b"vmt");
        write(&custom.join("old_dir.vpk"), &build_vpk(1, &[("vtf", "materials/Titan2/Content/Items/emote", "1842_2")]));
        write(&custom.join("old_000.vpk"), b"chunk");
        let names = vec!["Titan DLC".to_owned(), "old_dir.vpk".to_owned()];
        let report = move_to_backup(&custom, &names, NOW).expect("moved");

        let undo = restore_backup(&custom, &report.backup_name).expect("restored");
        assert_eq!(undo.restored, ["Titan DLC", "old_000.vpk", "old_dir.vpk"]);
        assert!(custom.join("Titan DLC").join(T2_EMOTE).is_file());
        assert!(custom.join("old_000.vpk").is_file());
        assert!(!report.backup_dir.exists());
        assert_eq!(find_legacy(&custom).len(), 2);
    }

    #[test]
    fn undo_refuses_other_folders_and_name_clashes() {
        let dir = tempfile::tempdir().expect("tempdir");
        let custom = dir.path().join("custom");
        write(&custom.join("Titan DLC").join(T2_EMOTE), b"vmt");
        write(&custom.join("myhud/resource/ui/a.res"), b"hud");
        let report = move_to_backup(&custom, &["Titan DLC".to_owned()], NOW).expect("moved");
        for bad in ["myhud", "../custom", "_titan_backup_/..", "", "_titan_backup_1999-01-01"] {
            assert!(restore_backup(&custom, bad).is_err(), "{bad}");
        }
        // Something new of the same name: nothing moves, the backup stays.
        write(&custom.join("Titan DLC/readme.txt"), b"new");
        assert!(restore_backup(&custom, &report.backup_name).is_err());
        assert!(report.backup_dir.join("Titan DLC").join(T2_EMOTE).is_file());
        assert!(custom.join("myhud/resource/ui/a.res").is_file());
    }

    #[test]
    fn utc_dates() {
        assert_eq!(utc_date(0), (1970, 1, 1));
        assert_eq!(utc_date(951_782_400), (2000, 2, 29));
        assert_eq!(utc_date(1_798_761_599), (2026, 12, 31));
        assert_eq!(utc_date(1_798_761_600), (2027, 1, 1));
    }
}
