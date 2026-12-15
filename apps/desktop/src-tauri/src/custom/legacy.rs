//! Old Titan 2 DLC left in `tf/custom`: find it, show it, and move it into a
//! dated backup folder so the current content pack can replace it.
//!
//! Before Titan Desktop, players installed the Titan DLC by hand (the GitHub
//! repo `titantf/Titan-DLC`, usually extracted as `tf/custom/Titan DLC`, and
//! its file-host mirrors). It was retired on 11 Dec 2026 and its files now
//! come in the `titan-core` pack; a stale copy clashes with newer files.
//!
//! Detection is deliberately narrow. An entry (folder or VPK directly in
//! `tf/custom`) is legacy DLC only when it holds files in Titan 2's own
//! folders (`materials/Titan2`, `models/Titan2`, `sound/Titan2.1`,
//! `sound/Titan2`) and either:
//!
//! - **known files:** every file in it is a path of the Titan DLC
//!   (`game/.../configs/titan/content-pack.txt`, the list the game servers
//!   offer), whatever the entry is called; or
//! - **known name:** it is named like the DLC (`Titan DLC`, `Titan-DLC`,
//!   `Titan-DLC-<branch>` from a GitHub download) and holds nothing but
//!   `materials`, `models`, `sound`, `particles` and `maps` files (older DLC
//!   versions had files the current list no longer names).
//!
//! Loose files at an entry's root (readme, licence) and git metadata are
//! ignored. Installed Titan packs (`titan-<key>` with a pack state file) and
//! earlier backup folders never match. Anything else, including a folder that
//! mixes DLC files with other content, is left alone.
//!
//! Moving it to a backup folder, and back (undo), is in [`cleanup`].

pub mod cleanup;

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use serde::Serialize;
use tauri::State;

use super::{scan_dir, EntryKind};
use crate::content::manifest::{PACK_PREFIX, STATE_FILE};
use crate::error::AppResult;
use crate::state::AppState;

/// Job key of a legacy cleanup (a `custom:` job, so it excludes backups).
pub const JOB_LEGACY: &str = "custom:legacy";
/// Prefix of the backup folders inside `tf/custom`.
pub const BACKUP_PREFIX: &str = "_titan_backup_";

/// Every file of the retired Titan DLC, relative to `tf/` (generated from
/// `titantf/Titan-DLC`; one path per line, `//` comments).
const DLC_FILES: &str = include_str!("../../../../../game/tf/addons/sourcemod/configs/titan/content-pack.txt");

/// Titan 2's own folders: no other mod uses these names.
const TITAN2_FOLDERS: [&str; 4] = ["materials/titan2/", "models/titan2/", "sound/titan2.1/", "sound/titan2/"];

/// Top folders of the DLC (a known-name entry may hold only these).
const DLC_TOP_FOLDERS: [&str; 5] = ["materials/", "models/", "sound/", "particles/", "maps/"];

/// Repository metadata of a git clone of the DLC (never game content).
const REPO_METADATA: [&str; 2] = [".git/", ".github/"];

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum LegacyReason {
    /// Every file is a known Titan DLC file.
    KnownFiles,
    /// Named like the DLC and holds only DLC folders.
    KnownName,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LegacyEntry {
    pub name: String,
    pub kind: EntryKind,
    pub size: u64,
    pub file_count: u64,
    /// VPK data chunks moved with the entry.
    pub chunks: Vec<String>,
    pub reason: LegacyReason,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LegacyScan {
    pub custom_dir: PathBuf,
    pub entries: Vec<LegacyEntry>,
    pub total_size: u64,
}

/// The DLC file list, lowercased (TF2 paths are case-insensitive).
fn dlc_files() -> &'static HashSet<String> {
    static FILES: OnceLock<HashSet<String>> = OnceLock::new();
    FILES.get_or_init(|| {
        DLC_FILES
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty() && !line.starts_with("//"))
            .map(|line| line.replace('\\', "/").to_ascii_lowercase())
            .collect()
    })
}

/// `Titan DLC`, `titan_dlc`, `Titan-DLC`, `Titan-DLC-main` (GitHub archives
/// are `<repo>-<branch or commit>`), any case; a `.vpk` of the same name too.
fn is_dlc_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    let stem = lower
        .strip_suffix("_dir.vpk")
        .or_else(|| lower.strip_suffix(".vpk"))
        .unwrap_or(&lower);
    let normalised: String = stem.chars().map(|c| if c == ' ' || c == '_' { '-' } else { c }).collect();
    match normalised.strip_prefix("titan-dlc") {
        Some("") => true,
        Some(rest) => rest.strip_prefix('-').is_some_and(|tag| {
            tag == "main"
                || tag == "master"
                || ((7..=40).contains(&tag.len()) && tag.chars().all(|c| c.is_ascii_hexdigit()))
        }),
        None => false,
    }
}

fn starts_with_any(path: &str, prefixes: &[&str]) -> bool {
    prefixes.iter().any(|p| path.starts_with(p))
}

/// Why an entry is legacy Titan 2 DLC, or `None` to leave it alone.
/// `paths` are the entry's files, lowercase and `/`-separated.
pub fn legacy_reason(name: &str, paths: &[String]) -> Option<LegacyReason> {
    let lower = name.to_ascii_lowercase();
    // `titan-<key>` is an installed pack's folder; `Titan-DLC-main` is not.
    if lower.starts_with(BACKUP_PREFIX) || (lower.starts_with(PACK_PREFIX) && !is_dlc_name(name)) {
        return None;
    }
    if paths.iter().any(|p| p.trim_start_matches('/') == STATE_FILE) {
        return None;
    }
    // Game files only: root files (readme, licence) and git metadata never load.
    let files: Vec<&str> = paths
        .iter()
        .map(|p| p.trim_start_matches('/'))
        .filter(|p| p.contains('/') && !starts_with_any(p, &REPO_METADATA))
        .collect();
    let known = dlc_files();
    let has_titan2 = files.iter().any(|p| starts_with_any(p, &TITAN2_FOLDERS) && known.contains(*p));
    if !has_titan2 {
        return None;
    }
    if files.iter().all(|p| known.contains(*p)) {
        return Some(LegacyReason::KnownFiles);
    }
    if is_dlc_name(name) && files.iter().all(|p| starts_with_any(p, &DLC_TOP_FOLDERS)) {
        return Some(LegacyReason::KnownName);
    }
    None
}

/// Legacy entries directly in `custom_dir` (folders and VPKs; disabled
/// entries in `custom_disabled` are not loaded and are left alone).
pub fn find_legacy(custom_dir: &Path) -> Vec<LegacyEntry> {
    scan_dir(custom_dir, true)
        .into_iter()
        .filter(|s| s.entry.kind != EntryKind::File)
        .filter_map(|s| {
            legacy_reason(&s.entry.name, &s.paths).map(|reason| LegacyEntry {
                name: s.entry.name,
                kind: s.entry.kind,
                size: s.entry.size,
                file_count: s.entry.file_count,
                chunks: s.entry.chunks,
                reason,
            })
        })
        .collect()
}

#[tauri::command]
pub async fn scan_legacy_content(state: State<'_, AppState>) -> AppResult<LegacyScan> {
    let tf2 = state.tf2().await?;
    Ok(tokio::task::spawn_blocking(move || {
        let entries = find_legacy(&tf2.custom_dir);
        LegacyScan {
            total_size: entries.iter().map(|e| e.size).sum(),
            custom_dir: tf2.custom_dir,
            entries,
        }
    })
    .await?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::custom::detect::build_vpk;

    pub(super) const T2_EMOTE: &str = "materials/Titan2/Content/Items/emote/1842_2.vmt";
    const T2_EMOTE_VTF: &str = "materials/Titan2/Content/Items/emote/1842_2.vtf";

    pub(super) fn write(path: &Path, data: &[u8]) {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).expect("mkdir");
        }
        std::fs::write(path, data).expect("write");
    }

    fn lower(paths: &[&str]) -> Vec<String> {
        paths.iter().map(|p| p.to_ascii_lowercase()).collect()
    }

    /// A real DLC path outside the Titan 2 folders (MvM HUD icon).
    fn shared_dlc_file() -> String {
        dlc_files()
            .iter()
            .find(|p| p.starts_with("materials/hud/"))
            .expect("the list has HUD icons")
            .clone()
    }

    #[test]
    fn the_dlc_list_is_loaded() {
        let files = dlc_files();
        assert!(files.len() > 7000, "{}", files.len());
        assert!(files.contains(&T2_EMOTE.to_ascii_lowercase()));
        assert!(!files.iter().any(|p| p.starts_with("//") || p.is_empty()));
    }

    #[test]
    fn dlc_names() {
        for name in ["Titan DLC", "titan_dlc", "Titan-DLC", "Titan-DLC-main", "TITAN-DLC-master", "titan-dlc.vpk", "Titan-DLC-2ac82fc7"] {
            assert!(is_dlc_name(name), "{name}");
        }
        for name in ["titan", "titan-core", "titandlc", "my titan dlc", "Titan DLC backup", "Titan DLC 2", "dlc"] {
            assert!(!is_dlc_name(name), "{name}");
        }
    }

    #[test]
    fn only_titan2_content_matches() {
        let shared = shared_dlc_file();
        // Any name: every file is a DLC file, with Titan 2's own folders.
        let pure = lower(&[T2_EMOTE, T2_EMOTE_VTF, &shared, "readme.md", ".git/head"]);
        assert_eq!(legacy_reason("stuff", &pure), Some(LegacyReason::KnownFiles));
        // DLC files of shared folders only (no Titan 2 folder): left alone.
        assert_eq!(legacy_reason("Titan DLC", std::slice::from_ref(&shared)), None);
        // A HUD with one Titan 2 file mixed in: left alone.
        let mixed = lower(&[T2_EMOTE, "resource/ui/hudplayerhealth.res"]);
        assert_eq!(legacy_reason("myhud", &mixed), None);
        assert_eq!(legacy_reason("Titan DLC", &mixed), None);
        // Titan 2 folder name but a file the DLC never had, under another name.
        let unknown = lower(&[T2_EMOTE, "materials/titan2/content/items/emote/my_own.vtf"]);
        assert_eq!(legacy_reason("emotes", &unknown), None);
        // ...under the DLC's own name it is an older DLC version.
        assert_eq!(legacy_reason("Titan DLC", &unknown), Some(LegacyReason::KnownName));
        let with_maps = lower(&[T2_EMOTE, "maps/mvm_titan_old.bsp", "sound/titan2.1/content/old.mp3"]);
        assert_eq!(legacy_reason("Titan-DLC-main", &with_maps), Some(LegacyReason::KnownName));
        // The DLC's name is not enough: no Titan 2 file, nothing to do.
        assert_eq!(legacy_reason("Titan DLC", &lower(&["materials/x.vtf"])), None);
        // A Titan 2 path the DLC list does not have is not a marker.
        assert_eq!(legacy_reason("Titan DLC", &lower(&["materials/titan2/mine.vtf"])), None);
    }

    #[test]
    fn installed_packs_and_backups_never_match() {
        let files = lower(&[T2_EMOTE, T2_EMOTE_VTF]);
        assert_eq!(legacy_reason("titan-core", &files), None);
        assert_eq!(legacy_reason("_titan_backup_2026-12-13", &files), None);
        let mut with_state = files.clone();
        with_state.push(STATE_FILE.to_owned());
        assert_eq!(legacy_reason("core-copy", &with_state), None);
        assert_eq!(legacy_reason("empty", &[]), None);
    }

    #[test]
    fn finds_folders_and_vpks_in_a_custom_folder() {
        let dir = tempfile::tempdir().expect("tempdir");
        let custom = dir.path().join("custom");
        write(&custom.join("Titan DLC").join(T2_EMOTE), b"vmt");
        write(&custom.join("Titan DLC").join(T2_EMOTE_VTF), b"vtf");
        write(&custom.join("Titan DLC/maps/mvm_old.bsp"), b"bsp");
        write(&custom.join("Titan DLC/README.md"), b"readme");
        write(&custom.join("myhud/resource/ui/hudplayerhealth.res"), b"hud");
        write(&custom.join("myhud").join(T2_EMOTE), b"copied emote");
        write(&custom.join("titan-core/.titan-pack.json"), b"{}");
        write(&custom.join("titan-core").join(T2_EMOTE), b"vmt");
        write(&custom.join("hitsounds/sound/ui/hitsound.wav"), b"wav");
        write(&custom.join("notes.txt"), b"x");
        write(&custom.join("old_dir.vpk"), &build_vpk(2, &[("vmt", "materials/Titan2/Content/Items/emote", "1842_2")]));
        write(&custom.join("old_000.vpk"), b"chunk");
        write(&custom.join("hud_dir.vpk"), &build_vpk(2, &[("res", "resource/ui", "a")]));
        write(&dir.path().join("custom_disabled/Titan DLC").join(T2_EMOTE), b"vmt");

        let found = find_legacy(&custom);
        let names: Vec<&str> = found.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, ["old_dir.vpk", "Titan DLC"]);
        assert_eq!(found[0].kind, EntryKind::Vpk);
        assert_eq!(found[0].reason, LegacyReason::KnownFiles);
        assert_eq!(found[0].chunks, ["old_000.vpk"]);
        assert_eq!(found[1].reason, LegacyReason::KnownName);
        assert_eq!(found[1].file_count, 4);
        assert_eq!(found[1].size, 3 + 3 + 3 + 6);
    }
}
